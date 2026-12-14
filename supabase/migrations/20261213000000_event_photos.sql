-- Photos the site owner chooses on /ops, shown instead of the organizer's own.
-- One row per organizer and title, so it covers every date of a recurring event.
create table if not exists public.event_photos (
  key text primary key check (char_length(key) <= 500),
  url text not null check (char_length(url) <= 600),
  updated_at timestamptz not null default now()
);

-- Anyone may read (the pictures are public); only the server's service-role key can write.
alter table public.event_photos enable row level security;
drop policy if exists "event photos are public" on public.event_photos;
create policy "event photos are public" on public.event_photos for select using (true);
grant select on public.event_photos to anon, authenticated;

-- Where the uploaded files live: a public bucket, images only, 3 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('event-photos', 'event-photos', true, 3145728, array['image/jpeg'])
on conflict (id) do nothing;
