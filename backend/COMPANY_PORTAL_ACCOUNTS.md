# Company portal accounts

Named accounts for the people responsible for a company's programs, replacing
anonymous review links over time.

## Pieces

- `models/CompanyPortalUser.js` — one person: company, username (unique,
  lowercase), email (normalized), scrypt password hash, role, status, programs.
  - `COMPANY_ADMIN` sees every non-archived program of its company.
  - `PROGRAM_MANAGER` sees only the programs in `campaignIds`.
- `models/CompanyPortalSession.js` — server-side sessions. Only the SHA-256 of
  the bearer token is stored. Company sessions: 12 h absolute, 2 h idle.
  Admin views: 30 min, scoped to one program. A TTL index removes expired rows.
- `models/CompanyPortalAuditLog.js` — login, failed-login threshold, invitation,
  setup, reset request/completion, status update, outcome, CSV export, admin
  view opened, account created/updated/disabled/reactivated.
- `services/companyPortalAuth.js` — rules (hashing, tokens, limits, scope).
- `services/companyPortalAccountRoutes.js` — HTTP routes; applicant listing,
  status updates, outcome and CSV reuse the same functions as the legacy link.

## Flows

- One account per company (role COMPANY_ADMIN, all programs). The server
  refuses a second account however it is attempted.
- Company sign-up (the default): on `/company-portal/login` → «إنشاء حساب
  للجهة», the company types its email. If it is the company's contact email or
  a program's applicant-notification email on file, that inbox gets a
  one-time 24 h link (`/company-portal/register#token=…`); the account email is
  fixed to it. The answer on screen is the same for any email. If the company
  already has an account, the email only reminds it of the username.
  Limits: 3 requests per email and 10 per IP per hour.
- Fallback when no email is on file: in Admin → برامج التقديم → مسؤولو الجهة, press
  "رابط تسجيل للمسؤول", choose the role and programs, and send the copied link
  (`/company-portal/register#token=…`). It works once, for 7 days. The
  responsible picks their own name, username, email and password, is signed in
  straight away and gets a confirmation email. Only the token's hash is stored
  (`company_portal_signup_links`); unused links are listed in the panel and can
  be cancelled. The admin still disables, re-enables or resets accounts there.
  Programs archived after the link was made are dropped at sign-up.
- Alternative: the admin creates the account (“إنشاء الحساب بنفسي”).
  The person gets an invitation email with a one-time link
  (`/company-portal/set-password#token=…`, 72 h). No password is ever emailed
  or visible to Darbak staff.
- Login: `/company-portal/login`, username + password. Failures return one
  generic message. Limits: 8 failures per username and 30 per IP per 15 min
  (in memory, single API instance).
- Forgot password: always the same response. Active accounts with that email
  get a one-hour, single-use link (`/company-portal/reset-password#token=…`).
  Setting a password ends every existing session and sends a confirmation.
- Tokens travel in the URL fragment, are removed from the address bar on load,
  and are stored hashed. Consuming a token and setting the password is one
  conditional write, so a link works once.
- Admin view: "فتح بوابة المتقدمين" opens `/company-portal/admin-view/<id>` in a
  new tab. That page asks the API for a 30-minute view session using the admin
  password already held by the admin tab. A copied URL has no admin password
  and opens nothing. Status changes in this view are recorded as `admin`.

## Session storage (why not an HttpOnly cookie yet)

The site (`darbak.space`) and the API (`darbak-api.onrender.com`) are
different sites, so an API cookie would be a third-party cookie, which Safari
and iOS block. The bearer token is therefore kept in the tab's
`sessionStorage` (never `localStorage`); it ends with the tab and the server
can revoke it. To move to `HttpOnly; Secure; SameSite=Lax` cookies, serve the
API from a subdomain such as `api.darbak.space`.

## Legacy links and migration

Existing links keep working:

- per-program review link `/company-applications/<shareToken>`
- company link `/company/<slug>?access=<token>` (and the digest emails that use it)

Plan:

1. Now: create an account for each company with active programs. The admin
   card shows "نسخ الرابط القديم" only as a secondary action.
2. When every active company has an active account, set
   `COMPANY_LEGACY_PORTAL_LINKS=off` on the API. Legacy endpoints then answer
   `410` with a pointer to `/company-portal/login`. No data is deleted, and
   setting the variable back to `on` restores them.
3. Later, stop generating new share tokens and remove the legacy pages.

## Email

Emails go through the existing Resend sender (`RESEND_API_KEY`,
`CONTACT_EMAIL_FROM`). If it is not configured the account is still created
and the admin panel says the email was not sent.
