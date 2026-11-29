# Private founder troubleshooting

## Access

The current server-verified founder can open linked generation expenses and
download the actual saved output to investigate errors. No policy configuration
file, separate activation step or per-result creator permission is required.
The privacy page and saved-result notice disclose this founder-only support
access. This engineering access policy is not a legal-compliance guarantee.

Anonymous users, ordinary users and all staff roles are denied by the server.
Every preview and download checks the founder's current database role. Ordinary
creator-only content and job endpoints remain unchanged; there is no impersonation.
The retired per-result permission endpoints return HTTP 410 so stale clients do
not show a working grant/revoke control. Historical permission rows are left
untouched but are no longer consulted. Existing private policy files are ignored.

## Saved content and downloads

Expense links must match the exact content ID, creator ID and content type.
Missing/inconsistent references are never guessed from titles or dates.
Email and auxiliary provider expenses do not become generation links.
All seven generation formats use existing previews and native exporters.
Worksheets reuse the original PDF/JPEG handlers or Unicode/structured exporter.
No review or download regenerates content or calls a model.

Saved content must still exist within the original 24-hour deadline. Deleted
and expired results remain unavailable even when their expense records exist.
No output mirror, recovery from backups or extended retention is introduced.
Recorded request options are prospective; historical options are not invented.

Every native download requires fresh authorization against the sanitized saved
snapshot hash. Server-side exports recheck the founder role and content deadline
after rendering. Worksheet exports are bounded to 25 pages and 40 MB responses.
The viewer clears local state on close, sign-out or expiry.

## Privacy and audit

Review responses are private/no-store, with bounded payloads and rate limiting.
Review payloads are limited to 24 MB, bounded nesting and node counts.
Only embedded raster images with matching PNG/JPEG/WebP/GIF magic bytes are
allowed. Arbitrary remote/private media URLs and executable content are omitted.
Exact source originals are never queried. Recognizable credentials and
unnecessary structured account identifiers are redacted; this is not complete
personal-information detection.

The privacy notice explains access to saved requests, results and recorded settings
for error investigation, with no training or public sharing. Downloaded diagnostic
files must be inspected/redacted before any external submission and kept private
for the support purpose. Downloaded bytes cannot be recalled from a device.

The minimal audit records founder ID, expense ID, action, outcome and time.
It never records prompt/output bodies or teacher identities. Audit entries older
than 30 days are pruned on access and hourly while initialized/running.
Only the audit table is initialized; legacy permission tables are not dropped.

## Verification

`npx tsx --test server/founder-review.test.ts server/private-access.test.ts`
checks founder access without extra activation, nonfounder/staff denial, role
revocation, exact references, expiry/deletion, redaction, snapshot freshness,
native worksheet files, all seven formats and SQL ownership/retention predicates.
Use only isolated synthetic content for preview tests.
