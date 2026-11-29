# Private founder troubleshooting

## What ships

Owner Expenses links to actual recent saved generations using all three stored
references: content ID, creator ID and content type. Missing/inconsistent links
are not guessed. Email/auxiliary charges do not become document links.
All seven existing generation types use the existing preview components and
native client exporters; worksheet exports reuse the original PDF/JPEG handlers
or the Unicode/structured exporter. No model is called. Request options are
recorded prospectively without original reference images; historical options
are not reconstructed. The original recorded prompt is shown, with recognizable
credentials redacted. Output differences introduced for safety are reported.

## Two independent prerequisites, default off

1. **Operational/legal approval:** no enabled production approval is included.
   A private `founder-review-policy.config.json` must record the reviewed notice
   version, lawful-basis assessment reference and approval time. It must not
   contain legal documents, personal details or credentials.
2. **Per-result creator permission:** after reading the in-product notice, the
   actual creator explicitly allows the named founder-only troubleshooting
   purpose and confirms authority. Existing records have no permission by
   default. The founder/staff cannot grant it for another account.

Publishing the privacy page, a founder flag, or adding a config file does **not**
by itself establish compliance. Until these prerequisites are established,
the expense action explains why review is paused or permission is missing.
The rest of the combined release can operate while review stays paused.

This is engineering guidance, not legal advice. Before enabling production:

- Establish the controller/processor roles, specific support purpose and lawful
  basis; update the actual notice delivered to affected users before collecting
  permission. Keep a record of the applicable notice and assessment.
- Determine whether school instructions, a DPA, parent/guardian authorization,
  sensitive-data restrictions, confidentiality and access controls require more
  than an individual teacher's click. Do not enable this path for child or school
  data when those requirements have not been met.
- Assess applicable national notice, consent/withdrawal, purpose limitation,
  cross-border transfer, data-subject rights and retention requirements for the
  actual operating countries. The review must cover the product's named scope:
  ASEAN (including Vietnam), African markets (including Uganda), GCC, China,
  Australia, North/South America and the EU/EEA (including relevant AI Act duties).
  A regional checklist is not proof of national applicability or compliance.
- Confirm how withdrawn consent and already downloaded support copies are handled.
  This release creates no support archive, automatic upload or training pipeline.
  Local downloaded files must be handled/deleted under the approved support policy.
- Record professional review/approval where required. Do not label an approval
  as completed simply to remove the gate.

Only after that work is actually complete, an operator can create the private
production file (replace the angle-bracket values with real evidence references):

```json
{
  "enabled": true,
  "environment": "production",
  "noticeVersion": "troubleshooting-2026-11-v1",
  "approvedAt": "<ISO timestamp after approval>",
  "assessmentReference": "<reference to completed notice/lawful-basis assessment>"
}
```

Do not add it to Git or dist. The release backs up/preserves this file but never
creates an enabled one. Absence, invalid data, a future approval time or a preview
approval fails closed. Changing it takes effect on subsequent requests without
restarting or updating unrelated environment variables. To pause, remove the
file or set `enabled:false`; revocation of individual permission remains possible.

Development approvals require `environment:"development"` and an explicit
`testUserIds` array. They are only for synthetic test creators and are refused
by the production server. No development approval is deployed.

## Access, storage and limits

- The ordinary creator-only content/job APIs are unchanged. Founder routes query
  the current account from the database on every request; staff rights never
  imply access. There is no impersonation or account-wide generation browser.
- PostgreSQL receives additive permission/audit tables only. Permission rows
  contain content/creator identifiers, notice version and grant/revocation times,
  never duplicate prompts/images. They cascade when their result is deleted.
- Each review and native-export authorization verifies exact stored references,
  active permission, policy and the existing 24-hour deadline. Exports requiring
  server rendering recheck after rendering. Changed snapshots require reopening.
- Responses are private/no-store; the viewer clears local state on close,
  account change or expiry. Nothing is saved in local storage or a public bucket.
  Once displayed or downloaded, bytes cannot be recalled from a person's device.
- Review payloads are limited to 24 MB / bounded nesting and node counts; worksheet
  export is limited to 25 pages and a bounded response. Too-large results fail
  explicitly; normal creator access is not changed.
- Only embedded PNG/JPEG/WebP/GIF raster data with matching magic bytes is allowed
  as media. No remote or relative private image URL is fetched. Executable/SVG
  payloads, credential fields, source originals and account-identifier fields are
  omitted. The separate exact-logo source table is never queried.
- Diagnostic export contains the sanitized saved request/output and safe context,
  not unrelated history or account identifiers. Automatic redaction is **not**
  comprehensive PII detection: inspect/redact before uploading anywhere.
- Minimal audit: acting founder ID, expense ID, action, outcome, time. No prompt,
  output, teacher identity, headers or cookie bodies. Entries older than 30 days
  are pruned on access and hourly while initialized/running; the initial access
  after a stopped server also prunes. No output retention is extended.

## Verification

`npx tsx --test server/founder-review.test.ts server/private-access.test.ts`
checks founder/nonfounder/staff isolation, policy/consent, exact references,
expiry/deletion, redaction, snapshot freshness, native worksheet files and all
seven saved output types. Preview fixtures use only isolated synthetic accounts.
