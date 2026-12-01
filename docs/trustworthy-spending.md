# BrightBoard spending evidence

## Meaning of the numbers

- **Calculated from reported usage** is reported request usage multiplied by a
  versioned standard paid USD rate table. It is not an invoice or credit-balance
  reading. Free-tier allowances, taxes, custom pricing and credits are not guessed.
- **Provider-reported billing** is founder-imported Google billing data. The app
  validates structure, scope, precision and duplicates, not source authenticity.
  An owner-labelled final report is not independently verified payment evidence.
- **Legacy estimate** preserves older per-image/per-slide expense allowances.
  No historical record is rewritten as a real Google charge.
- **Usage unavailable / unpriced** is unknown, not zero. The calculated subtotal
  includes only priced requests, with an explicit coverage count.

## Monthly expense browsing

The existing Expenses page defaults to the current calendar month, including the
whole last day in the browser's local timezone. “This month” follows the current
month on focus and a one-minute clock check; choosing a historical month or custom
From/To range leaves that selection fixed. The same range feeds expense entries,
manual/legacy summaries and the new usage panel. Expense entries are paginated
20 at a time; request details have a bounded scroll area and show at most the
latest 500 requests, while the database sums all recorded requests in the range.
Daily boundaries are sent as exclusive-end ISO instants; adjacent months do not
double-count midnight records.
Manual entries keep their entered calendar date (stored at UTC midnight) and
are filtered using separate UTC calendar bounds. Automatic entries represent
actual instants and use the selected local-day instant bounds. Date-only values
are displayed without shifting them into the preceding day in UTC-minus zones.

## Recording and coverage

`generationFetch` records direct Gemini REST attempts before sending them and
observes the same JSON object the existing caller consumes. It does not clone
successful high-resolution responses or store request/response content. The
existing text, image, reference analysis and artwork review wrappers are covered.
Helpers using that transport without a job context remain visible as auxiliary
requests. Ordinary external requests and model-list reads are excluded.

Each real retry is a separate local attempt; updating its usage/dimensions is an
upsert, not another financial entry. Provider response IDs, where supplied, are
diagnostic references, not assumed globally unique billing identifiers. HTTP or
network errors without complete usage, abandoned responses, missing rates and
interrupted attempts remain unknown. A successful provider response followed by
a lesson parsing/rendering/saving failure retains its observed usage.

SDK/OpenAI-compatible or streaming audio/image paths not using this JSON
consumption boundary are not fully covered. The coverage warning is shown in
the report. No assertion is made that recorded API requests capture every
Google-project charge or external application.

Rates were checked at https://ai.google.dev/gemini-api/docs/pricing on
2026-12-01. Input, cached input, output and thinking are counted without using
`totalTokenCount` as an extra charge. Image output tokens are removed from text
output before applying image rates. Missing image modality breakdowns are
unpriced. Unknown/preview model aliases are not blindly assigned a nearby
model's rate. Rates are not updated by changing which models generate content.
Check versioned prices periodically and add regression fixtures before changes.

Amounts use integer nanodollars and decimal strings, not per-request rounded
cents. Existing integer-cent expense rows for new saved creations carry a
`usage-ledger` reference and are non-financial link rows; the expense UI displays
the linked job's priced usage subtotal instead of that placeholder. Legacy
summaries/dashboard are explicitly labelled; measured costs and billing imports
are not summed into them.

## Billing import

Download the header template in Expenses → Import Google billing evidence, or
map corresponding columns from a Google report. Missing shared scope fields can
be entered as explicit constants. Do not invent costs. The accepted normalized
fields are:

```
project_id,service,sku,period_start,period_end,currency,gross_cost,credits,report_status
```

- One project/service/currency/UTC period/status per file; one aggregated row per
  SKU. Only `Generative Language API` rows are accepted. Filter out other services.
- `period_start` inclusive and `period_end` exclusive, both `YYYY-MM-DD`.
- Signed decimal amounts, at most nine fractional digits; credits/discounts
  normally negative. Signed gross adjustments are retained.
- `report_status` is `preliminary` or `final`, based on the owner's source.
- Maximum 256 KB / 500 data rows. Duplicate SKU rows must be aggregated in the
  source report; arbitrary detailed billing exports need appropriate grouping.
- Preview displays scope and amounts before confirmation. Canonical digests
  block repeat imports even with different quoting/line endings.
- Overlapping periods cannot be added together. Explicit replacement is allowed
  only for the exact same project/currency/period; older evidence remains marked
  superseded. A preliminary report cannot replace a final report.

Configure the Google project owning BrightBoard's key using the attribution
control (never paste the key). Attribution applies only to newly started
requests; project identity is not inferred from a secret key or retroactively
assigned. Multiple apps sharing that project can generate external usage that
the BrightBoard ledger does not observe.

Imported reports appear separately with gross/credits/net, source period and
import time. A USD comparison, when attributed requests exist in the same
project/period, is a difference from the known recorded standard-price subtotal,
not a per-SKU/per-lesson invoice match. Other currencies are not converted or
combined; no report is added to its corresponding calculated usage.

## Storage, privacy and rollout

Three additive tables are initialized against the app's existing PostgreSQL:
usage ledger, billing import evidence, and project-attribution settings. This
follows this externally hosted project's existing additive schema pattern; it
does not replace the database. Review these additions before VPS release.
Provider calls are not retried because a reporting write fails; the report
shows a process-local failed-write warning. Database outages can leave gaps and
that warning resets on restart; the dashboard does not claim invoice completeness.

Financial metadata follows the existing expense record retention (no automatic
purge). No prompt, attachment, full output, credential, key-bearing URL or
customer identity is added to the ledger. Saved-creation links remain subject to
the existing ownership rules and 24-hour content retention; financial records do
not resurrect expired documents. Corrected billing imports keep an audit trail.
Deleting an old expense link does not delete underlying usage/billing evidence.

No paid calls, new Google billing infrastructure, production migration, push or
deployment are part of local verification. Use the safe additive release build,
not the wiping legacy build, and preserve the owner's VPS environment and limits.

## Verification for this change

- 22 spending/date/import tests, 12 existing founder-alert tests and 22 existing
  image-setting/memory tests passed. The date suite also passed in
  America/Los_Angeles, including manual-day boundaries and leap years.
- PostgreSQL temporary-table integration passed for exact sums, repeat attempt
  upserts, saved-result links, unknown failures, duplicate reports and retained
  correction history; no existing financial rows were changed.
- The additive production build passed. Full type checking still reports the
  existing 20 errors in unrelated integration/custom-auth typing; none are in
  the new spending/date components.
- A fixture-intercepted browser pass verified monthly/custom intervals, full
  final-day inclusion, 20/20/5 pagination, month reset, cost provenance labels
  and 390px layout. The date display fix was then verified in that same browser.
  This was not a real founder login or live billing-data validation.
- Browser CSV upload was blocked by the test tool's file-upload authorization;
  the full browser import/confirm journey is unverified. Parser, mapping,
  preview/confirmation authorization and database correction behavior were
  checked without browser uploads. No workaround bypassed that restriction.
