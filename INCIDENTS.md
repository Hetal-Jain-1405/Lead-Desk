<!-- how you found it, what caused it and how you fixed it -->

## Overnight leads missing from the morning digest

- **How it was found:** Leads submitted after midnight, such as at 1:00 AM, were missing from the 9:00 AM summary.
- **Cause:** The digest selected leads from the previous calendar day only, ending at 11:59:59 PM IST, so it excluded leads submitted after midnight.
- **Fix:** Changed the digest to select the 24-hour window from 9:00 AM IST the previous day up to (but not including) 9:00 AM IST on the digest day. The email now states the covered time range, and tests check overnight leads and both window boundaries.

## Dashboard lead count reset after Lambda cold starts

- **How it was found:** The dashboard's `leadsToday` count could return to zero after an AWS Lambda cold start.
- **Cause:** The count was stored in an in-memory variable, which is not persistent across Lambda instances or restarts.
- **Fix:** Removed the in-memory counter and query SQLite with `COUNT(*)` for leads created within the current IST calendar day. A test verifies persisted counts and the IST day boundaries.

## Leads list takes several seconds to load

- **How it was found:** The leads list became slow to load with a few hundred leads.
- **Cause:** The endpoint fetched the leads, then made separate owner-name and notes-count queries for each lead. Since each hosted SQLite query takes about 10 ms, these N+1 round trips accumulated into several seconds.
- **Fix:** Replaced the per-lead lookups with a single SQL query that left-joins owners and aggregates note counts, preserving the existing response fields and newest-first ordering. A test verifies owner names, note counts, and ordering.

## Sales manager can see Accounts leads

- **How it was found:** A sales manager reported seeing leads belonging to the Accounts team.
- **Cause:** The access scope treated managers the same as admins and returned all leads without filtering by team.
- **Fix:** Kept all-team visibility for admins and restricted managers to leads in their own team. Member visibility rules remain unchanged. A test verifies that managers only see their team's leads while admins can see leads across teams.

## Existing lead notes appear empty

- **How it was found:** After the latest database migration, notes on existing leads appeared empty.
- **Cause:** Migration `003_notes_content.sql` copied note text from `body` to `content` only when `content IS NOT NULL`. Newly added `content` values are `NULL`, so existing note text was not copied, while the lead detail endpoint reads from `content`.
- **Fix:** Added migration `004_notes_content_backfill.sql` to copy `body` into `content` where `content IS NULL`, preserving any content already present. A migration test verifies the backfill and preservation behavior.

## Duplicate enquiries create duplicate leads and thank-you emails

- **How it was found:** People on slow mobile connections sometimes tapped Send more than once, resulting in duplicate leads and thank-you messages.
- **Cause:** The form reused a `submission_id` for retries, but the API did not use it to identify duplicate submissions, and the database did not enforce uniqueness.
- **Fix:** The API now inserts leads using the submission ID as an idempotency key and returns the existing lead for retries without sending another thank-you email. Migration `005_unique_lead_submission_id.sql` clears submission IDs from later duplicate rows while preserving those leads, then adds a unique partial index for non-null submission IDs. A regression test verifies concurrent retries create one lead and send one email.

