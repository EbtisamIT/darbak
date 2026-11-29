# Auto Apply supply scheduling

Google Cloud project `darbak-auto-apply-prod` schedules HTTP POST requests to the existing Render API. Configure the jobs in the same Scheduler location.

| Job | Cron | Zone | HTTPS target |
| --- | --- | --- | --- |
| darbak-auto-apply-supply-discovery | `0 0,6,12,18 * * *` | Asia/Riyadh | https://api.darbak.space/api/internal/auto-apply-supply/run |
| darbak-auto-apply-supply-verification | `0 3 * * *` | Asia/Riyadh | https://api.darbak.space/api/internal/auto-apply-supply/verification/run |

Use the existing dedicated bearer credential as the `Authorization` header for both jobs. Keep the credential in the production configuration and the Scheduler request header. Restrict access to the job configuration and keep the header out of logs, shell history, and source control. Use a 300-second deadline and zero Scheduler retries. The existing Mongo lease serializes jobs and canonical ingestion deduplicates repeated discoveries.

The internal routes require `AUTO_APPLY_SUPPLY_COLLECTOR_ENABLED=true` and `AUTO_APPLY_REAL_SEND_ENABLED=false`. The scheduler bearer credential is read from `AUTO_APPLY_SUPPLY_COLLECTOR_TOKEN`. No other flags or credentials need to be changed when search and classification already work in Production.

- Discovery caps are eight queries, 20 pages, 25 new supply records, and five AI classifications per run. The run does not import legacy channels. Targeted searches run during verification.
- Verification caps are 20 records, two search queries per record, and five classifications. Optional environment variables `MAX_VERIFICATION_RECHECKS_PER_RUN`, `MAX_VERIFICATION_SEARCH_QUERIES_PER_RECORD`, and `MAX_AI_RECLASSIFICATIONS_PER_SWEEP` can lower these caps.
- Confirm the discovery smoke finishes before forcing the verification job once. Read the results in Opportunity Inbox under the daily supply summary. Both jobs update canonical internal supply only.
- The daily summary and Render logs flag repeated discovery, fetch, and classifier failures. Render logs authentication failures as `auto_apply_supply_scheduler_auth_failed` with the route and no credential.
