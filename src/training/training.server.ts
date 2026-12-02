// Training videos, server side. See ./README.md.
import type { Viewer } from "@/lib/board/darin.server";
import {
  FALLBACK_VIDEOS,
  PLAYLIST_ID,
  WATCHED_SHARE,
  type MyProgress,
  type TeamPerson,
  type TrainingState,
  type TrainingVideo,
} from "@/training/types";

type Sql = Awaited<ReturnType<typeof import("@/lib/db").getSql>>;

export async function trainingSql(): Promise<Sql> {
  const { getSql } = await import("@/lib/db");
  return getSql();
}

const VIDEO_ID = /^[\w-]{11}$/;
const LIST_TTL = 60 * 60 * 1000;
let cached: { at: number; videos: TrainingVideo[] } | null = null;

function clockToSeconds(text: string | undefined) {
  if (!text) return 0;
  const parts = text.split(":").map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

/** Pull each video (id, title, length) out of a playlist page's ytInitialData. */
export function parsePlaylist(data: unknown): TrainingVideo[] {
  const found: TrainingVideo[] = [];
  const seen = new Set<string>();
  const add = (id: unknown, title: unknown, seconds: number) => {
    if (typeof id !== "string" || !VIDEO_ID.test(id) || seen.has(id)) return;
    if (typeof title !== "string" || !title.trim()) return;
    seen.add(id);
    found.push({ id, title: title.trim(), seconds });
  };
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    const o = node as Record<string, unknown>;
    const lockup = o.lockupViewModel as Record<string, any> | undefined;
    if (lockup) {
      const title = lockup.metadata?.lockupMetadataViewModel?.title?.content;
      const clock = JSON.stringify(lockup).match(/"text":"(\d+:\d\d(?::\d\d)?)"/)?.[1];
      add(lockup.contentId, title, clockToSeconds(clock));
      return;
    }
    const old = o.playlistVideoRenderer as Record<string, any> | undefined;
    if (old) {
      add(old.videoId, old.title?.runs?.[0]?.text ?? old.title?.simpleText, Number(old.lengthSeconds) || 0);
      return;
    }
    for (const value of Object.values(o)) walk(value);
  };
  walk(data);
  return found;
}

/** The playlist, read from YouTube at most once an hour; the built-in list if that fails. */
export async function loadVideos(): Promise<TrainingVideo[]> {
  if (cached && Date.now() - cached.at < LIST_TTL) return cached.videos;
  let videos = FALLBACK_VIDEOS;
  try {
    const response = await fetch(`https://www.youtube.com/playlist?list=${PLAYLIST_ID}&hl=en`, {
      headers: { "Accept-Language": "en-US,en;q=0.9", "User-Agent": "Mozilla/5.0" },
      signal: AbortSignal.timeout(4000),
    });
    if (response.ok) {
      const html = await response.text();
      const start = html.indexOf("var ytInitialData = ");
      if (start >= 0) {
        const from = start + "var ytInitialData = ".length;
        const end = html.indexOf(";</script>", from);
        const parsed = parsePlaylist(JSON.parse(html.slice(from, end)));
        if (parsed.length > 0) videos = parsed;
      }
    }
  } catch {
    // YouTube unreachable or changed its page: keep the built-in list.
  }
  cached = { at: Date.now(), videos };
  return videos;
}

type Row = {
  person_id: string;
  video_id: string;
  furthest_seconds: number;
  watched_at: string | Date | null;
};

type BoardJson = {
  techs?: { id: string; name?: string; kind?: string; shopId?: string }[];
  shops?: { id: string; name?: string }[];
};

async function loadPeople(sql: Sql) {
  const rows = await sql.query<{ data: string }>("select data from board_state where id = $1", ["main"]);
  const raw = rows[0]?.data;
  const board: BoardJson = raw ? (typeof raw === "string" ? JSON.parse(raw) : raw) : {};
  const shops = new Map((board.shops ?? []).map((shop) => [shop.id, shop.name ?? shop.id]));
  const people: Omit<TeamPerson, "watched" | "lastWatched">[] = [
    { id: "darin", name: "Darin Dinis", role: "owner", shopName: "Region" },
    { id: "arun", name: "Arun", role: "owner", shopName: "CEO" },
  ];
  for (const tech of board.techs ?? []) {
    if (!tech?.id || tech.id === "darin" || tech.id === "arun") continue;
    people.push({
      id: tech.id,
      name: tech.name || tech.id,
      role: tech.kind === "manager" ? "manager" : "technician",
      shopName: shops.get(tech.shopId ?? "") ?? "",
    });
  }
  return people;
}

const iso = (value: string | Date | null) =>
  value == null ? null : value instanceof Date ? value.toISOString() : String(value);

export async function buildState(sql: Sql, viewer: Viewer, withTeam: boolean): Promise<TrainingState> {
  const videos = await loadVideos();
  const ids = new Set(videos.map((video) => video.id));
  const mineRows = await sql.query<Row>(
    "select person_id, video_id, furthest_seconds, watched_at from training_progress where person_id = $1",
    [viewer.personId],
  );
  const mine: MyProgress[] = mineRows
    .filter((row) => ids.has(row.video_id))
    .map((row) => ({ videoId: row.video_id, furthest: Number(row.furthest_seconds) || 0, watched: row.watched_at != null }));

  let team: TeamPerson[] | null = null;
  if (withTeam && viewer.role === "owner") {
    const all = await sql.query<Row>(
      "select person_id, video_id, furthest_seconds, watched_at from training_progress where watched_at is not null",
    );
    const counts = new Map<string, { watched: number; last: string | null }>();
    for (const row of all) {
      if (!ids.has(row.video_id)) continue;
      const entry = counts.get(row.person_id) ?? { watched: 0, last: null };
      entry.watched += 1;
      const at = iso(row.watched_at);
      if (at && (!entry.last || at > entry.last)) entry.last = at;
      counts.set(row.person_id, entry);
    }
    team = (await loadPeople(sql)).map((person) => ({
      ...person,
      watched: counts.get(person.id)?.watched ?? 0,
      lastWatched: counts.get(person.id)?.last ?? null,
    }));
  }
  return { videos, mine, team };
}

/** How many videos this person hasn't finished. */
export async function leftFor(sql: Sql, personId: string) {
  const videos = await loadVideos();
  const ids = new Set(videos.map((video) => video.id));
  const rows = await sql.query<{ video_id: string }>(
    "select video_id from training_progress where person_id = $1 and watched_at is not null",
    [personId],
  );
  const done = rows.filter((row) => ids.has(row.video_id)).length;
  return { left: Math.max(0, videos.length - done), total: videos.length };
}

/** Save how far someone has played through a video; marks it watched at 90%. */
export async function saveProgress(
  sql: Sql,
  personId: string,
  videoId: string,
  furthest: number,
  duration: number,
) {
  const videos = await loadVideos();
  const video = videos.find((item) => item.id === videoId);
  if (!video) throw new Error("That video isn't in the training list");
  const length = duration > 0 ? duration : video.seconds;
  const reached = Math.max(0, Math.min(furthest, length || furthest));
  const watched = length > 0 && reached >= length * WATCHED_SHARE;
  await sql.query(
    `insert into training_progress (person_id, video_id, furthest_seconds, duration_seconds, watched_at, updated_at)
     values ($1, $2, $3, $4, case when $5 then now() else null end, now())
     on conflict (person_id, video_id) do update
       set furthest_seconds = greatest(training_progress.furthest_seconds, excluded.furthest_seconds),
           duration_seconds = coalesce(excluded.duration_seconds, training_progress.duration_seconds),
           watched_at = coalesce(training_progress.watched_at, excluded.watched_at),
           updated_at = now()`,
    [personId, videoId, reached, length > 0 ? length : null, watched],
  );
  return { watched };
}
