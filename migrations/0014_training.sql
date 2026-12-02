-- Training videos (Tools > Training). One row per person per video, never in
-- board_state. furthest_seconds only moves forward through normal playback, so
-- skipping ahead doesn't count; a video is watched at 90% of its length.
create table if not exists training_progress (
  person_id text not null,
  video_id text not null,
  furthest_seconds real not null default 0,
  duration_seconds real,
  watched_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (person_id, video_id)
);
