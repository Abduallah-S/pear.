create table public.pear_saved_itineraries (
  user_id uuid not null references auth.users (id) on delete cascade,
  itinerary_id text not null
    check (char_length(itinerary_id) between 1 and 160),
  itinerary jsonb not null
    check (
      jsonb_typeof(itinerary) = 'object'
      and octet_length(itinerary::text) <= 1048576
    ),
  updated_at timestamptz not null default now(),
  primary key (user_id, itinerary_id)
);

alter table public.pear_saved_itineraries enable row level security;
revoke all on public.pear_saved_itineraries from public, anon, authenticated;
grant select, insert, update on public.pear_saved_itineraries to authenticated;

create policy "Users can read their saved itineraries"
on public.pear_saved_itineraries
for select to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can save their own itineraries"
on public.pear_saved_itineraries
for insert to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users can update their saved itineraries"
on public.pear_saved_itineraries
for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);
