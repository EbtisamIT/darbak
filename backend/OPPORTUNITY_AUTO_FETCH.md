# Automatic opportunity sourcing

`services/opportunityAutoFetch.js` finds cooperative-training adverts without
admin input. Once every 20 hours it:

1. runs 12 web searches (Brave, past week, `BRAVE_SEARCH_API_KEY`);
2. reads up to 30 result pages it has not read before
   (`opportunityautofetchseen`, forgotten after 45 days);
3. extracts each page with the quick-add extraction, giving the model the
   page's outbound links so it can pick the organisation's own application link;
4. merges copies of the same advert published by several sites;
5. compares with every opportunity already in the database.

| Situation | Result |
| --- | --- |
| Organisation already has an open or draft opportunity, or the same application link exists | nothing added |
| New organisation, official application link, ≥2 conditions, and a deadline or ≥2 sites | published |
| Anything else (no official link, organisation seen before, same careers site under another name) | draft for admin review |
| Not co-op, no organisation name, deadline passed, page says closed | ignored |

At most 10 opportunities are created per run. Set
`OPPORTUNITY_AUTO_FETCH_PUBLISH=off` to send everything to review.

The admin **الفرص** view shows the drafts (publish / edit then publish /
dismiss) and what was published automatically in the last 14 days (withdraw).
Only opportunities created by this service can be changed through these
endpoints (admin auth): `GET /api/admin/opportunities/auto-fetch`,
`POST /api/admin/opportunities/auto-fetch/run`,
`POST /api/admin/opportunities/:id/auto-fetch/{publish|dismiss|unpublish|keep}`.

Scheduling follows the link checker: an in-process hourly timer plus a trigger
when an admin opens the view, because Render's free plan sleeps without traffic.

Tests: `node tests/opportunityAutoFetch.test.js`,
`INBOX_TEST_RUNTIME=<dir with mongodb-memory-server> node tests/opportunityAutoFetch.integration.js`,
and `src/components/opportunityAdmin/OpportunityAutoFetch.test.jsx`.
