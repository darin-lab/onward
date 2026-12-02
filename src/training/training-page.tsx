// Training videos page: Tools > Training. See ./README.md.
import { useCallback, useEffect, useRef, useState } from "react";
import { isOwnerViewer } from "@/lib/board/model";
import { useBoard } from "@/lib/board/store";
import { cn } from "@/lib/cn";
import { trainingProgress, trainingState } from "@/training/training.functions";
import type { MyProgress, TeamPerson, TrainingState, TrainingVideo } from "@/training/types";

function clock(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
}

export function TrainingPage() {
  const viewer = useBoard((state) => state.viewer);
  const owner = isOwnerViewer(viewer);
  const [state, setState] = useState<TrainingState | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<"mine" | "team">("mine");
  const [playing, setPlaying] = useState<string | null>(null);

  const load = useCallback(() => {
    void trainingState({ data: { team: owner } })
      .then((next) => {
        setState(next);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, [owner]);
  useEffect(load, [load]);

  const markLocal = useCallback((videoId: string, furthest: number, watched: boolean) => {
    setState((current) => {
      if (!current) return current;
      const others = current.mine.filter((item) => item.videoId !== videoId);
      const before = current.mine.find((item) => item.videoId === videoId);
      const next: MyProgress = {
        videoId,
        furthest: Math.max(before?.furthest ?? 0, furthest),
        watched: Boolean(before?.watched) || watched,
      };
      return { ...current, mine: [...others, next] };
    });
  }, []);

  if (failed) return <p className="text-muted">Training didn't load. Check your connection and try again.</p>;
  if (!state) return <p className="text-muted">Loading training…</p>;

  const progress = new Map(state.mine.map((item) => [item.videoId, item]));
  const done = state.videos.filter((video) => progress.get(video.id)?.watched).length;
  const total = state.videos.length;
  const upNext = state.videos.find((video) => !progress.get(video.id)?.watched) ?? null;
  const index = playing ? state.videos.findIndex((video) => video.id === playing) : -1;
  const current = index >= 0 ? state.videos[index] : null;

  return (
    <div>
      <h1 className="text-4xl text-ink">Training</h1>
      {owner ? (
        <div className="mt-4 grid grid-cols-2 rounded-md bg-surface p-1 shadow-border">
          {(["mine", "team"] as const).map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                if (id === "team") load();
              }}
              className={cn(
                "min-h-11 rounded font-display text-sm tracking-wide uppercase italic",
                tab === id ? "bg-honey text-honey-fg" : "text-muted",
              )}
            >
              {id === "mine" ? "My videos" : "Team progress"}
            </button>
          ))}
        </div>
      ) : null}

      {tab === "team" && owner ? (
        <TeamProgress team={state.team ?? []} total={total} />
      ) : (
        <>
          <div className="mt-5">
            <p className="text-sm text-muted">Driven Auto Care Onboarding Series</p>
            <div className="mt-2 flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-raised">
                <div className="h-full bg-honey" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
              </div>
              <p className="text-sm whitespace-nowrap text-ink tabular-nums">
                {done} of {total} watched
              </p>
            </div>
          </div>

          {current ? (
            <section className="mt-5">
              <Player
                key={current.id}
                video={current}
                start={progress.get(current.id)}
                onProgress={markLocal}
              />
              <h2 className="mt-3 text-xl text-ink">{current.title}</h2>
              <p className="mt-1 text-sm text-muted">
                {progress.get(current.id)?.watched
                  ? "Watched ✓"
                  : "Play it through to check it off. Skipping ahead doesn't count."}
              </p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={index <= 0}
                  onClick={() => setPlaying(state.videos[index - 1]?.id ?? null)}
                  className="min-h-12 rounded-md bg-surface px-3 text-left text-sm text-ink shadow-border disabled:opacity-40"
                >
                  ← Previous
                </button>
                <button
                  type="button"
                  disabled={index >= total - 1}
                  onClick={() => setPlaying(state.videos[index + 1]?.id ?? null)}
                  className="min-h-12 rounded-md bg-surface px-3 text-right text-sm text-ink shadow-border disabled:opacity-40"
                >
                  Next →
                </button>
              </div>
            </section>
          ) : upNext ? (
            <button
              type="button"
              onClick={() => setPlaying(upNext.id)}
              className="mt-5 flex w-full items-center gap-4 rounded-2xl bg-surface p-4 text-left shadow-border"
            >
              <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-honey" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="size-5" fill="#fff">
                  <path d="M8 5v14l11-7z" />
                </svg>
              </span>
              <span className="min-w-0">
                <span className="block text-xs tracking-wide text-honey uppercase">
                  {progress.get(upNext.id)?.furthest ? "Pick up where you left off" : "Up next"}
                </span>
                <span className="block text-ink">{upNext.title}</span>
              </span>
            </button>
          ) : (
            <p className="mt-5 rounded-2xl bg-surface p-4 text-ink shadow-border">
              You've watched every training video. Nice work.
            </p>
          )}

          <ol className="mt-6 border-t border-line">
            {state.videos.map((video, i) => {
              const mine = progress.get(video.id);
              const share = video.seconds && mine ? Math.min(1, mine.furthest / video.seconds) : 0;
              return (
                <li key={video.id} className="border-b border-line">
                  <button
                    type="button"
                    onClick={() => setPlaying(video.id)}
                    className={cn("flex min-h-14 w-full items-center gap-3 py-2 text-left", playing === video.id && "text-honey")}
                  >
                    <span
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                        mine?.watched ? "bg-[#1d3a26] text-[#6ee08a]" : "bg-raised text-muted",
                      )}
                    >
                      {mine?.watched ? "✓" : i + 1}
                    </span>
                    <span className={cn("min-w-0 flex-1 text-sm", mine?.watched ? "text-muted" : "text-ink")}>
                      {video.title}
                    </span>
                    <span className="shrink-0 text-xs text-muted tabular-nums">
                      {mine?.watched ? "Watched" : share > 0.02 ? `${Math.round(share * 100)}%` : video.seconds ? clock(video.seconds) : ""}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}

type YTPlayer = {
  getCurrentTime(): number;
  getDuration(): number;
  getPlayerState(): number;
  destroy(): void;
};
type YTNamespace = {
  Player: new (
    el: HTMLElement,
    options: {
      videoId: string;
      playerVars?: Record<string, number | string>;
      events?: { onStateChange?: (event: { data: number }) => void };
    },
  ) => YTPlayer;
};
declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YTNamespace> | null = null;
function youtubeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve) => {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        previous?.();
        if (window.YT) resolve(window.YT);
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

const PLAYING = 1;
const PAUSED = 2;
const ENDED = 0;

/**
 * The YouTube player. "furthest" only grows through normal playback (steps of
 * up to 3 seconds from a spot already reached), so jumping ahead doesn't count.
 * Saves every 10 seconds of play, on pause, at the end and when leaving.
 */
function Player({
  video,
  start,
  onProgress,
}: {
  video: TrainingVideo;
  start: MyProgress | undefined;
  onProgress: (videoId: string, furthest: number, watched: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let player: YTPlayer | null = null;
    let timer: number | undefined;
    let cancelled = false;
    let furthest = start?.furthest ?? 0;
    let last = start?.watched ? 0 : Math.max(0, furthest - 2);
    let saved = furthest;
    let sinceSave = 0;

    const save = () => {
      if (!player || furthest <= saved + 0.5) return;
      const duration = player.getDuration() || video.seconds;
      saved = furthest;
      sinceSave = 0;
      const sent = furthest;
      void trainingProgress({ data: { videoId: video.id, furthest: sent, duration } })
        .then((result) => onProgress(video.id, sent, result.watched))
        .catch(() => {
          saved = 0; // try again on the next save
        });
    };

    const tick = () => {
      if (!player || player.getPlayerState() !== PLAYING) return;
      const now = player.getCurrentTime();
      const step = now - last;
      if (step > 0 && step <= 3 && last <= furthest + 3) furthest = Math.max(furthest, now);
      last = now;
      sinceSave += 1;
      if (sinceSave >= 10) save();
    };

    youtubeApi()
      .then((YT) => {
        if (cancelled || !host.current) return;
        const mount = document.createElement("div");
        host.current.replaceChildren(mount);
        player = new YT.Player(mount, {
          videoId: video.id,
          playerVars: {
            playsinline: 1,
            rel: 0,
            start: start?.watched ? 0 : Math.max(0, Math.floor((start?.furthest ?? 0) - 2)),
          },
          events: {
            onStateChange: ({ data }) => {
              if (!player) return;
              if (data === PLAYING) last = player.getCurrentTime();
              if (data === ENDED) {
                const duration = player.getDuration();
                if (duration && furthest >= duration - 5) furthest = duration;
                save();
              }
              if (data === PAUSED) save();
            },
          },
        });
        timer = window.setInterval(tick, 1000);
      })
      .catch(() => setError(true));

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      save();
      player?.destroy();
    };
    // The player is rebuilt per video (keyed by id); progress callbacks stay stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video.id]);

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
      <div ref={host} className="absolute inset-0 [&>iframe]:h-full [&>iframe]:w-full" />
      {error ? (
        <p className="absolute inset-0 flex items-center justify-center p-4 text-center text-sm text-muted">
          The video player didn't load.
        </p>
      ) : null}
    </div>
  );
}

function TeamProgress({ team, total }: { team: TeamPerson[]; total: number }) {
  const [open, setOpen] = useState<string | null>(null);
  const groups = new Map<string, TeamPerson[]>();
  for (const person of team) {
    const key = person.role === "owner" ? "Darin & Arun" : person.shopName || "No shop";
    groups.set(key, [...(groups.get(key) ?? []), person]);
  }
  const order = ["Fremont", "Campbell", "San Ramon", "San Jose", "Castro Valley"];
  const names = [...groups.keys()].sort((a, b) => {
    const rank = (n: string) => (n === "Darin & Arun" ? 99 : order.indexOf(n) === -1 ? 50 : order.indexOf(n));
    return rank(a) - rank(b);
  });
  if (team.length === 0) return <p className="mt-6 text-muted">No one to show yet.</p>;

  return (
    <div className="mt-5 grid gap-3">
      {names.map((name) => {
        const people = [...(groups.get(name) ?? [])].sort(
          (a, b) => Number(b.role === "manager") - Number(a.role === "manager") || a.name.localeCompare(b.name),
        );
        const finished = people.filter((p) => total > 0 && p.watched >= total).length;
        const isOpen = open === name;
        return (
          <section key={name} className="rounded-2xl bg-surface shadow-border">
            <button
              type="button"
              onClick={() => setOpen(isOpen ? null : name)}
              aria-expanded={isOpen}
              className="flex min-h-14 w-full items-center justify-between gap-3 px-4 text-left"
            >
              <span className="text-lg text-ink">{name}</span>
              <span className="text-sm text-muted">
                {finished} of {people.length} finished
              </span>
            </button>
            {isOpen ? (
              <ul className="grid gap-3 px-4 pb-4">
                {people.map((person) => (
                  <li key={person.id}>
                    <div className="flex items-center gap-3">
                      <span className="w-32 truncate text-sm text-ink">
                        {person.name}
                        {person.role === "manager" ? <span className="text-muted"> · Mgr</span> : null}
                      </span>
                      <span className="h-2 flex-1 overflow-hidden rounded-full bg-raised">
                        <span
                          className={cn("block h-full", person.watched >= total ? "bg-[#3DDC84]" : "bg-honey")}
                          style={{ width: `${total ? Math.min(100, (person.watched / total) * 100) : 0}%` }}
                        />
                      </span>
                      <span className="w-12 text-right text-sm text-ink tabular-nums">
                        {person.watched}/{total}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-muted">
                      {person.lastWatched
                        ? `Last finished ${new Date(person.lastWatched).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`
                        : "Not started"}
                    </p>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
