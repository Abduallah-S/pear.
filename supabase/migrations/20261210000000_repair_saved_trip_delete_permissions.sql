grant delete on public.pear_saved_itineraries to authenticated;

drop policy if exists "Users can delete their saved itineraries"
on public.pear_saved_itineraries;

create policy "Users can delete their saved itineraries"
on public.pear_saved_itineraries
for delete to authenticated
using ((select auth.uid()) = user_id);
