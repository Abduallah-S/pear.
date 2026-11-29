# Enable live trip sharing

Use the team’s Supabase project with email/password sign-in and Realtime enabled.

1. Apply `migrations/20261128000000_shared_trips.sql` to the project. Use the Supabase SQL Editor or the team’s existing migration workflow.
2. Create `.env.local` in the Pear project folder with the project URL and browser-safe publishable key (or legacy anon key).

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
   ```

3. Restart `npm.cmd run dev` in PowerShell. For a cross-device demo, set the same variables on the hosted Pear build and use its HTTPS URL. If email confirmation is enabled, configure the app's URL in Supabase Auth.

## Try the feature

Generate a local itinerary, choose **Share trip**, sign in, and create an edit link. This opens a shared copy and leaves the local itinerary saved on that device. Open the link in a separate browser profile and sign in with a second account. Forward the same link to a third account and verify that all open itineraries update when someone changes a stop. **Leave trip** returns to the local itinerary. Use the edit link to reopen the shared copy.

A connection is required to open the shared copy and save edits. If another editor saves first, Pear loads the newer itinerary so the other person can review it and retry their change.
