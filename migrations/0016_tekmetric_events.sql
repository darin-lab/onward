-- Every webhook Tekmetric sends, kept exactly as it arrived. Nothing on the
-- board reads this yet; it is the record the January 2027 switch is built from.
create table if not exists tekmetric_events (
  id bigserial primary key,
  received_at timestamptz not null default now(),
  shop_id text not null,
  event text not null,
  body text not null
);
create index if not exists tekmetric_events_received on tekmetric_events (received_at desc);
