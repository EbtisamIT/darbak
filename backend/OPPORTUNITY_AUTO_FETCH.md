# Automatic opportunity sourcing

`services/opportunityAutoFetch.js` finds cooperative-training adverts without
admin input. Once every 20 hours it:

1. runs 25 web searches, large employers first (Brave, past month, `BRAVE_SEARCH_API_KEY`);
2. reads up to 60 result pages it has not read before
   (`opportunityautofetchseen`, forgotten after 45 days);
3. extracts each page with the quick-add extraction, giving the model the
   page's outbound links so it can pick the organisation's own application link;
4. merges copies of the same advert published by several sites;
5. compares with every opportunity already in the database.

| Situation | Result |
| --- | --- |
| Organisation already has an open or draft opportunity, or the same application link exists | nothing added |
| Not co-op, no organisation name, deadline passed, advert or official page says closed | ignored |
| Everything else | saved as a **draft** for the admin to approve |

Nothing is published without the admin. (`OPPORTUNITY_AUTO_FETCH_PUBLISH=on`
would publish a clearly new organisation with an official link and clear
conditions; it is off by default.) At most 10 opportunities are created per run.

A draft is filled the way the admin fills one by hand: categories with their
specialties (a broad field gets every specialty of its category, learned from
saved opportunities), audience and mode defaults, the organisation's logo
(from its earlier opportunity or its own application page), plus the
requirements / benefits / duration sections.

The admin **الفرص** view shows the drafts with a preview of the student view (publish / edit then
publish / dismiss) and what was published automatically in the last 14 days (withdraw).
Only opportunities created by this service can be changed through these
endpoints (admin auth): `GET /api/admin/opportunities/auto-fetch`,
`POST /api/admin/opportunities/auto-fetch/run`,
`POST /api/admin/opportunities/:id/auto-fetch/{publish|dismiss|unpublish|keep}`.

Scheduling follows the link checker: an in-process hourly timer plus a trigger
when an admin opens the view, because Render's free plan sleeps without traffic.

Tests: `node tests/opportunityAutoFetch.test.js`,
`INBOX_TEST_RUNTIME=<dir with mongodb-memory-server> node tests/opportunityAutoFetch.integration.js`,
and `src/components/opportunityAdmin/OpportunityAutoFetch.test.jsx`.
