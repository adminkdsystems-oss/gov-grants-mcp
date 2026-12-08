# Public Government Grants & Procurement Feed (MCP)

Fetches strictly public U.S. federal grant opportunities from **Grants.gov** into clean, structured JSON for businesses, grant writers, and AI agents.

## Who It's For
- **Grant Writers & Nonprofits:** Daily new-grant alerts sorted by newest posted (`openDate|desc`) or closing soonest (`closeDate|asc`).
- **GovCon & B2B Sales Teams:** Track `posted|forecasted` R&D and procurement opportunities across DOE, DOD, NSF, HHS, and NASA.
- **AI Agents (Apify MCP — `mcp.apify.com`):** Zero-hallucination live federal grant lookup with ISO-8601 dates, CFDA/Assistance Listing numbers, and direct Grants.gov links.

## MCP Quick-Start
Connect this Actor to Claude Desktop, Cursor, or OpenAI Agents via `https://mcp.apify.com` using your Apify API token. Configured with `"permissions": "LIMITED_PERMISSIONS"` for safe AI-agent tool routing.

## Input Options
- `keyword` (default: `"technology"`): Search term for grant opportunities.
- `oppStatus` (default: `"posted"`): `posted`, `forecasted`, `posted|forecasted`, `closed`, or `archived`.
- `agencyCode` (default: `""`): Optional federal agency code (e.g., `NSF`, `HHS`, `DOE`).
- `aln` (default: `""`): Optional Assistance Listing / CFDA number (e.g., `81.135`, `47.070`).
- `sortBy` (default: `"openDate|desc"`): `""` (Relevancy), `"openDate|desc"` (Newest Posted), or `"closeDate|asc"` (Closing Soonest).
- `maxItems` (default: `25`): Maximum number of records to return (`1`–`500`).

## Pricing & Free Trial
- **Free Plan Trial:** Free-plan Apify users can run trial searches returning up to **25 grant opportunities per run**.
- **Paid Plans:** Paid Apify users unlock up to **500 grant opportunities per run** at **$1.50 per 1,000 rows**.

## Sample Output
```json
{
  "opportunityId": "350001",
  "opportunityNumber": "NSF-26-001",
  "title": "Example Public Tech Grant",
  "docType": "synopsis",
  "agencyCode": "NSF",
  "agencyName": "National Science Foundation",
  "status": "posted",
  "openDate": "01/01/2026",
  "openDateIso": "2026-01-01",
  "closeDate": "06/01/2026",
  "closeDateIso": "2026-06-01",
  "cfdaList": ["47.070"],
  "url": "https://www.grants.gov/search-results-detail/350001",
  "source": "grants.gov",
  "fetchedAt": "2026-12-08T00:00:00.000Z"
}
```

## Green-Zone Privacy Guarantee
- **Zero logins, zero cookies, zero personal data (PII):** Uses only the official public Grants.gov search API and automatically redacts any accidental email addresses or phone numbers in announcement titles.

---
*Disclaimer: This Actor is an independent data integration tool accessing public U.S. federal data via the official public Grants.gov REST API. It is not affiliated with, endorsed by, or sponsored by Grants.gov, HHS, or any U.S. government agency.*