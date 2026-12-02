-- Event photo, taken from the organizer's own event page (its social-preview image).
alter table public.events add column if not exists image_url text;
