# Training (Tools > Training)

Everyone (technicians, managers, Darin and Arun) can watch the Driven Auto Care Onboarding Series inside the app at `/training`.

- **Videos:** read from the YouTube playlist (`PLAYLIST_ID` in `types.ts`) on the server, at most once an hour. Each video shows once, even when the playlist lists it twice. If YouTube can't be read, the built-in list in `FALLBACK_VIDEOS` is used.
- **Tracking:** the YouTube player reports the play position every second. "Furthest" only grows through normal playback, so skipping ahead doesn't count. A video is watched at 90% (`WATCHED_SHARE`). Saved every 10 seconds of play, on pause, at the end and when leaving the video.
- **Storage:** `training_progress` table (migrations/0014_training.sql), one row per person per video. Never in `board_state`.
- **No alerts:** the "N left" count shows only inside the open Tools menu. No badge on the Tools button, no pop-up.
- **Team progress:** Darin and Arun only, grouped by shop.
