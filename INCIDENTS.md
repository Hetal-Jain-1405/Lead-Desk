<!-- how you found it, what caused it and how you fixed it -->

## Overnight leads missing from the morning digest

- **How it was found:** Leads submitted after midnight, such as at 1:00 AM, were missing from the 9:00 AM summary.
- **Cause:** The digest selected leads from the previous calendar day only, ending at 11:59:59 PM IST, so it excluded leads submitted after midnight.
- **Fix:** Changed the digest to select the 24-hour window from 9:00 AM IST the previous day up to (but not including) 9:00 AM IST on the digest day. The email now states the covered time range, and tests check overnight leads and both window boundaries.

## Dashboard lead count reset after Lambda cold starts

- **How it was found:** The dashboard's `leadsToday` count could return to zero after an AWS Lambda cold start.
- **Cause:** The count was stored in an in-memory variable, which is not persistent across Lambda instances or restarts.
- **Fix:** Removed the in-memory counter and query SQLite with `COUNT(*)` for leads created within the current IST calendar day. A test verifies persisted counts and the IST day boundaries.

