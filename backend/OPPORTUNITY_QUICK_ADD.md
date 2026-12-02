# Opportunity quick add and daily link check

Both live in the admin page under **الفرص**. They replace the opportunity
autopilot, which searched 11 fixed company sources and never matched how
opportunities are actually found (LinkedIn, email, government entities).

## Quick add

`POST /api/admin/opportunities/quick-add/extract` (admin auth) takes a pasted
advert — a link or its text — and returns a draft for the normal opportunity
form. **Nothing is saved**; the admin reviews and presses «إضافة الفرصة».

- Code: `services/opportunityQuickAdd.js`. Model: `OPENAI_OPPORTUNITY_MODEL`,
  falling back to the reward model default. Needs `OPENAI_API_KEY`.
- Links are fetched through the SSRF-safe `pinnedRequest` (HTTPS only, public
  addresses, 2 MB cap, at most four redirects). Login-walled sites (LinkedIn,
  X, Instagram…) and JavaScript-only pages are not read: the admin is asked to
  paste the advert text instead.
- Grounding: an application link or email is kept only if it appears in the
  advert; cities and major categories only from the form's own lists; a
  deadline only as an explicit date. Missing facts stay empty and are listed
  as warnings above the form (no deadline, not co-op, no application link).

## Daily link check

`services/opportunityLinkCheck.js` checks every active opportunity's
application link (or source link) about once a day:

| Result | Action |
| --- | --- |
| Page removed (404/410) on two separate days | Closed automatically (`status: expired`); listed for 14 days with undo |
| Page says applications are closed, or redirects to the site homepage | Listed under «فرص تحتاج قرارك»: close, or mark still open |
| Blocked, login wall, timeout, server error | Ignored. Never closes anything |

`mailto:` and login-walled links are skipped; deadline expiry
(`markExpiredOpportunities`) still applies to every opportunity.

Scheduling: an in-process timer (hourly, runs when 20 hours have passed) plus
a trigger when an admin opens the **الفرص** view, because Render's free plan
sleeps without traffic. A MongoDB lease (`opportunitylinkcheckstate`) keeps it
to one run at a time. The check sends one GET per opportunity with the
`DarbakDiscovery` user agent.

Endpoints (admin auth): `GET /api/admin/opportunities/link-check`,
`POST /api/admin/opportunities/link-check/run`,
`POST /api/admin/opportunities/:id/link-check/{close|keep|reopen}`.

Tests: `node tests/opportunityQuickAdd.test.js` and
`src/components/opportunityAdmin/OpportunityAdmin.test.jsx`.

## Student-facing sections

Opportunities carry optional `requirements[]`, `benefits[]` and `duration`
next to the older free-text `note`. The detail view
(`src/components/OpportunityDetailSections.jsx`) shows the full list of majors,
then «عن الفرصة», «شروط التقديم», «مدة التدريب» and «مزايا التدريب». An older
opportunity that only has `note` keeps its paragraph, or becomes a list when
the note was typed as one. Quick add fills the new fields in plain editorial
Arabic and strips emoji, markdown and list markers before the form is shown.
