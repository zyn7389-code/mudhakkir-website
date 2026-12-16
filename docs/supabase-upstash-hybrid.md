# Upstash + Supabase storage rollout

This migration keeps both providers active:

- Upstash remains the fast cache (15-second TTL), the rollback copy for migrated state, and the store for rate limits and high-frequency analytics.
- Supabase stores durable copies of posts, comments, votes, likes, and saved-item fingerprints.
- PDF and interactive HTML files remain in the existing file/CDN storage.

## Safe rollout

1. Run `supabase/migrations/202612120001_mudhakkir_state.sql` in the new Supabase project's SQL Editor.
2. Deploy the review branch after its preview checks are complete. The application defaults to Redis mode, so this does not switch production storage.
3. While signed in to the admin page, choose **نسخ البيانات إلى Supabase**. The operation copies only missing rows, verifies each copy, and reports conflicts without replacing existing Supabase data. It never deletes Upstash data.
4. After the migration report is clean, set `MUDHAKKIR_STORAGE_MODE=hybrid` for Production in Vercel and redeploy. Reads then use the Upstash cache first and Supabase as the durable source; writes commit to Supabase before refreshing Upstash.
5. Keep Upstash keys intact for rollback. Preview deployments stay in Redis mode until a separate Supabase preview database is connected.

The first rollout stores the current application JSON shapes as protected JSONB rows to avoid changing the website's data contract during migration. Analytics remain in Upstash because they are updated frequently. Normalize the relational tables later as a separate change after the dual-store path is stable.

The Supabase server credential (`SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_SECRET_KEY`) is read only by `server.js`; it must never be copied to browser code.

## After migration

Set `MUDHAKKIR_SUPABASE_ONLY=1` on Production and redeploy after verifying the migrated data. This takes precedence over hybrid mode, blocks Redis requests even when KV credentials remain installed, and uses the existing Supabase keys, account encryption and analytics period. Keep the existing session secret and analytics settings. Missing shared rows do not trigger imports from Redis. Backups identify missing historical rows separately. Redis copies stop receiving changes. Do not switch to Redis as a rollback or import its stale snapshot over live rows.

Run `npm run test:supabase` to exercise the application against isolated HTTP fixtures. The test rejects any contact with the configured Redis fixture.
