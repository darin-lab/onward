-- Call reflection clips up to 30 minutes. A clip that long is far over the
-- ~4.5 MB a Vercel request or response can carry, so it is stored and moved in
-- pieces, one row per piece. The pieces are deleted as soon as the email with
-- the clip has gone out.
create table if not exists call_audio_parts (
  call_id text not null,
  part integer not null,
  data text not null,
  primary key (call_id, part)
);

-- A new call stays hidden from the manager until every piece has arrived.
alter table call_reflections add column if not exists ready boolean not null default true;
