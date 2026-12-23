# Lead Desk – Backend Engineering Investigation & Improvements

## Issue 1: Leads missing from the morning digest

**User:**

I've noticed a data consistency issue in our daily lead summary.

Leads submited after midnight are mising from the next morning's 9 AM digest. For example, if a customer submits an enquiry at 1 AM, that lead doesn't appear in the 9 AM summary.

My initial hypothesis is that we're using calendar-day boundaries instead of the actual reporting window.

Before making changes:
1. Trace how the digest date range is calculated.
2. Check how timestamps are stored and whether timezone conversions are involved.
3. Verify the behaviour around midnight and the 9 AM boundary.

I'd like the reporting window to cover 9 AM on the previous day through 9 AM on the current day, using IST.

Please implement the smallest reliable fix and add regression tests for boundary conditions. Ensure consecutive reports don't include the same lead twice.

**Copilot:**

I traced the digest logic and confirmed that it was selecting the previous calendar day.

I updated the digest to use a half-open 24-hour IST interval, with an inclusive start and exclusive end. This includes overnight leads without overlapping adjacent reports.

I also updated the email to identify the reporting interval and added regression tests for overnight submissions and both 9 AM boundaries.

`app.js` already invokes the digest endpoint, so no changes were required there.

**Validation:** All 6 tests passed when run directly. The `npm test` command encountered a Windows-specific Node test-runner path issue.

---

## Issue 2: In-memory statistics resetting after AWS Lambda cold starts

**User:**

There's another issue related to our deployment architecture.

The application runs on AWS Lambda, where execution environments are not guaranteed to remain alive. Currently, `leadsToday` is maintained as an in-memory variable.

This creates a reliability problem because a Lambda cold start resets the variable, causing the statistics endpoint to report incorrect values.

My proposed solution is to derive the count directly from SQLite instead of maintaining process-local state.

Before implementing it:
1. Check where `leadsToday` is initialized and updated.
2. Identify how lead timestamps are stored.
3. Ensure the count uses the current IST calendar day.
4. Consider the performance implications of executing a database count query.

Replace the in-memory counter with a database-backed count while keeping the existing API response behaviour unchanged.

Add tests covering cold-start-independent statistics and IST date boundaries.

**Copilot:**

I replaced the in-memory counter with a SQLite `COUNT(*)` query that calculates the number of leads created during the current IST calendar day.

This ensures that the statistics are derived from persisted data rather than Lambda execution state.

I also added regression coverage for persisted leads and timezone boundaries.

**Validation:** All 7 tests passed.

---

## Issue 3: Slow leads listing endpoint

**User:**

The leads listing endpoint has started taking several seconds to respond, even though we currently have only a few hundred records.

My initial suspicion is that the database lacks appropriate indexes, but I don't want to introduce indexes without understanding the actual bottleneck.

Please investigate:
1. Inspect the SQL queries executed by the leads endpoint.
2. Identify whether there are repeated database calls inside loops.
3. Check existing indexes and query structure.
4. Consider the latency implications of our hosted database.

Determine the dominant cause before proposing a solution.

If the issue is an N+1 query pattern, explain exactly how it affects response time and suggest a solution that reduces database round trips.

Do not modify anything until the cause is established.

**Copilot:**

The investigation identified N+1 database round trips as the strongest performance bottleneck.

The endpoint fetched all leads and subsequently executed individual queries to retrieve note counts and owner information for each lead.

With hosted database queries taking approximately 10 ms according to the README, hundreds of sequential queries could explain the observed delay.

Missing secondary indexes may also contribute, but they would not eliminate the repeated network round trips.

No code changes were made during the investigation.

---

**User:**

Now that we've identified the N+1 query pattern, let's optimize it.

I want to preserve the existing API contract and response behaviour.

Please:
1. Replace per-lead owner lookups with a SQL JOIN.
2. Aggregate note counts in SQL instead of querying them individually.
3. Preserve leads ordering.
4. Ensure leads without owners still return `owner_name: null`.
5. Ensure leads without notes return `notes_count: 0`.

Add regression tests covering assigned and unassigned leads, note counts and ordering.

After implementation, inspect the generated SQL and diff to ensure that the optimization hasn't introduced unintended changes.

**Copilot:**

I replaced the repeated owner and notes queries with a single SQL query that joins owners and aggregates note counts.

The response fields and sorting behaviour remain unchanged.

Regression tests were added for assigned and unassigned leads, including note counts.

**Validation:** All 8 tests passed.

---

## Issue 4: Incorrect team-level access control

**User:**

A sales manager has reported that she can see leads belonging to the Accounts team.

I suspect the issue is related to how role-based access control is implemented in `access.js`.

Before changing the authorization logic, trace how the application determines lead visibility for each role.

The expected access rules should be:

- Admin: Can access leads across all teams.
- Manager: Can access all leads belonging to their own team, but not other teams.
- Member: Retains the existing assignment-based visibility restrictions.

Please verify whether the current implementation incorrectly treats managers as administrators.

Implement the correction centrally in the access-control layer rather than adding endpoint-specific conditions.

Add regression tests to verify both allowed and denied access scenarios.

**Copilot:**

The investigation confirmed that managers were receiving unrestricted visibility alongside administrators.

I updated `access.js` so administrators retain global access, while managers are restricted to their own teams.

Member visibility rules remain unchanged.

Regression tests confirm that a sales manager cannot access Accounts leads while administrators can access both teams.

**Validation:** All 9 tests passed.

---

## Issue 5: Existing notes disappearing after a database migration

**User:**

After the latest database migration, existing notes on leads are appearing empty.

I suspect a data migration issue rather than a problem with the frontend.

Please investigate the complete data flow:
1. Compare the old and new notes schemas.
2. Inspect the migration that introduced the new content column.
3. Trace how the lead detail endpoint retrieves note content.
4. Verify whether existing records were actually migrated.

I want to identify the root cause before modifying any migration files.

Pay particular attention to SQL NULL handling and migration execution order.

**Copilot:**

The investigation identified an incorrect condition in migration `003_notes_content.sql`.

The migration added the new `content` column and attempted to copy legacy text from `body`, but its UPDATE condition checked `content IS NOT NULL`.

Existing rows had NULL values in the newly added column, so their legacy content was never copied.

The lead detail endpoint reads from `notes.content`, which explains why existing notes appeared empty.

Since migration 003 had already been applied, modifying it would not repair production databases because the migration runner skips previously applied migrations.

The correct solution is a new migration that backfills missing content.

No files were changed during the investigation.

---

**User:**

Let's fix this through a new migration rather than modifying an already-applied migration.

I want the migration to be safe for databases where migration 003 has already executed.

Requirements:

1. Create a new sequentially numbered migration.
2. Copy legacy `body` values into `content` only when `content IS NULL`.
3. Preserve content that has already been migrated.
4. Ensure the migration can be executed safely through our existing migration runner.

Add a migration regression test that verifies both legacy data recovery and preservation of existing content.

Do not execute this against production as part of the implementation.

**Copilot:**

I created `004_notes_content_backfill.sql`, which copies legacy note text into the new content column only when the content is NULL.

This preserves already-migrated records.

I also added migration regression coverage.

**Validation:** All 10 tests passed.

Migration 004 still needs to be applied to the hosted database during deployment.

---

## Issue 6: Duplicate leads and duplicate thank-you emails

**User:**

The final issue concerns duplicate lead submissions.

Some customers receive the thank-you email twice, and their enquiries appear twice in the leads list.

The issue is particularly noticeable on mobile devices with slow network connections, where users sometimes tap the Send button multiple times.

The enquiry form is embedded on several external client websites.

My initial hypothesis is that the backend doesn't enforce idempotency, even though the frontend may already generate a submission identifier.

Before implementing a solution, trace the complete submission flow:

1. How does the frontend generate and reuse submission IDs?
2. Does the backend currently use that identifier?
3. Can concurrent requests create duplicate records?
4. At what point is the thank-you email sent?
5. Can the database enforce uniqueness reliably?

I want a solution that handles retries and concurrent submissions, not just a frontend button-disable mechanism.

Also consider existing production records that may already contain duplicate submission IDs.

**Copilot:**

The investigation confirmed that the frontend already reused a `submission_id` during retries, but the backend ignored it.

I implemented server-side idempotency.

The API now atomically inserts using the submission ID. When the same ID is received again, it returns the original lead ID rather than creating another record or sending another thank-you email.

I also created migration `005_unique_lead_submission_id.sql` to enforce uniqueness at the database level.

For historical duplicates, the migration preserves all existing lead rows, keeps the lowest-ID row associated with the submission key and clears the key from later duplicates so that the unique index can be created.

Historical duplicate lead records are not automatically deleted and may require separate cleanup.

**Validation:** All 11 tests passed.

Migration 005 must be applied to the hosted database before deploying the updated API because the new API implementation relies on its unique index.

---

# Final Engineering Summary

The six issues were investigated and addressed with a focus on correctness, data integrity, performance and production reliability.

| Area | Improvement |
|---|---|
| Digest scheduling | Corrected reporting window to 24-hour IST boundaries |
| Serverless architecture | Replaced in-memory statistics with SQLite aggregation |
| Database performance | Eliminated N+1 database round trips |
| Authorization | Corrected manager team-level access restrictions |
| Database migrations | Added a backward-compatible notes content backfill |
| Idempotency | Prevented duplicate submissions using database-enforced uniqueness |

**Testing:** The final reported regression suite passed with 11 tests.

**Production deployment considerations:**
- Apply migration 004 to repair existing note content.
- Apply migration 005 before deploying the updated API.
- Verify the hosted database and migration runner configuration.
- Monitor production behaviour after deployment.

**Engineering principle:** Every change was approached by first identifying the root cause, understanding the existing implementation, defining expected behaviour, implementing the smallest appropriate fix and validating it with regression tests.