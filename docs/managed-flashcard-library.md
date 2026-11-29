# Managed flashcards and staff access

## What remains unchanged

The existing 14 set IDs and allowlisted `/flashcard-images/...` URLs still work.
Their original PNG files are not deleted or regenerated. Existing public,
account, payment, generated-content and private-sharing data are not migrated.
No LLM, Gemini, or external image-generation provider is called by uploads,
library editing, sharing previews, hiring or PDF export.

The blue-theme changes and this library must ship with the queued founder
generation-review feature in **one combined release**, not separate live updates.

## Storage and permissions

* PostgreSQL keeps existing accounts, verified identities and job advertisements.
  Additive `library_staff` and `library_staff_audit` tables hold invitations,
  bound account IDs, explicit edit/publish/delete grants and their audit.
  Tables are initialized idempotently when first needed. No existing table is
  dropped, renamed or converted.
* A separate Cloudflare **D1** catalog database keeps draft/public snapshots,
  revisions, removal tombstones, media metadata, mutation audit and replay nonces.
* A separate private **R2** bucket holds normalized images and static PNG posters.
  Neither an `r2.dev` address nor a public bucket domain/CORS is enabled.
  Express serves a managed image only when it belongs to a currently published set or
  the current verified staff account can edit the library.
* Existing sharing storage is not repurposed. Shared cards are embedded by the
  existing document-sharing snapshot preparation; replacing/unpublishing a
  catalog image does not change already-saved shared snapshots.
* Ed25519 signatures use a catalog-specific purpose, derived on the server.
  Only the public verification key goes into the Worker. Session secrets and
  the Cloudflare setup credential never enter browser code or Cloudflare code.
  Management RPC requires a valid signature and single-use mutation nonce.
* Every management request loads the account and current staff grant anew.
  Revocation blocks subsequent requests immediately; it does not retroactively
  cancel an upload that was already authorized and in flight.
* A verified invited email must explicitly accept. Hiring advertisements never
  grant access. Staff cannot administer grants, jobs, founder expenses or owner
  status, and cannot publish/delete without the corresponding explicit grant.

## Editing and removal

Saving updates a draft only. A founder or publishing staff member must explicitly
publish it. Revision checks reject stale saves instead of overwriting another
editor. Catalog list ordering is a saved display-order value; card order is the
explicit ordered card list.

Unpublish and archive hide the live entry without erasing it. Restore returns
an unpublished draft so it cannot unintentionally republish old material.
Permanent removal requires an archived set and its exact ID as confirmation.
The removal tombstone prevents the built-in seed from resurrecting a deleted
set on the next deploy.

Original files and content-addressed R2 media are **not automatically purged**.
Removing a set removes its current catalog metadata/history, not downloaded
copies or independent shared documents. Uploads abandoned before saving may
remain private in R2. This is deliberate: safe storage reclamation requires
reference-aware retention, not deleting objects during a potentially concurrent
edit. Existing shared documents remain subject to their own revoke/delete rules.

## Upload and PDF limits

* PNG/JPEG/static WebP, GIF and animated WebP; no SVG, video or PDF uploads.
* 8 MB per source image; 20 files / 40 MB per client batch; 200 cards per set.
* Server limits total decoded pixels to 32 million, dimension to 8000 per frame,
  animation to 60 frames, and processing concurrency to one image.
* Re-encoding strips EXIF/GPS/comments. Images/posters are immutable and
  content-addressed, so retrying the same normalized file reuses it.
* Online motion has pause/play and reduced-motion support. PDF uses the static
  first-frame poster, never a remote provider or moving content.
* PDF export is bounded/rate-limited, uses 1/2/4 cards and portrait/landscape,
  and never fetches arbitrary remote image URLs.
* The normal document-sharing size limit still applies. Oversized embedded
  snapshots must fail explicitly rather than quietly share incomplete cards.

## Cloudflare provisioning and release

Resources have dedicated names:

| Environment | Worker, D1 database and private R2 bucket |
| --- | --- |
| Preview | `brightboard-catalog-preview` |
| Production | `brightboard-catalog` |

The management connector currently lacks D1/R2/Workers scopes. The existing
setup token separately passed live account-scoped checks and was used to verify
the preview service. Connector login alone is not proof of storage permission.

Build the main app additively, without wiping TV/downloads:

```sh
npx tsx script/build-managed-library-release.ts
```

For preview provisioning only:

```sh
node dist/catalog-deploy.mjs --preview --check-only
node dist/catalog-deploy.mjs --preview --apply --save-config
```

The setup program consumes securely configured `CLOUDFLARE_ACCOUNT_ID`,
`CLOUDFLARE_API_TOKEN` and `SESSION_SECRET`. `--apply` explicitly permits creating
only the named catalog resources. It refuses public buckets, wrong environment
configuration and replacing an existing Worker's trust key with a different
server's key. It performs a signed D1 health check and real R2 write/read/delete
probe before atomically saving the ignored private local config. Built-in
registration is idempotent and never overwrites editorial work.

**After** the combined release is reviewed, built, scoped onto GitHub main and
assigned an exact revision, use its new
`scripts/deploy-managed-library-release.sh REVISION` wrapper on the VPS.
The wrapper extracts setup artifacts into a private backup folder, provisions
and checks the production catalog **before** switching the main app, then runs
the existing BrightBoard-only deployment. It preserves the existing `.env`,
account database and sharing config; no global PM2 restart, `--update-env`,
dependency install, or other website changes.

The private `catalog-storage.config.json` is not committed/deployed from preview.
It points the running server to its own catalog service. Production refuses
preview catalog addresses. Without managed configuration, the public API
intentionally serves only the original read-only built-in collection; management
fails explicitly. Once configured, outages must not silently fall back to old
sets or resurrect unpublished content.

Do not call a GitHub push a completed live release. Verify the VPS revision,
public release manifest and actual published catalog/PDF before claiming live.

## Verification

```sh
npx tsx --test server/catalog.test.ts client/src/lib/managed-catalog.test.ts
npx tsx scripts/verify-catalog-storage.ts  # refuses production
node --test scripts/solid-blue-theme.test.cjs
```

The preview-only integration check creates its own uniquely named set, proves
private-upload isolation and byte-exact reads, exercises publication/revision
protection and removes that set afterward. Browser checks use disposable verified
development accounts/session fixtures without creating provider accounts,
sending emails or changing production authentication.

The completed browser pass covered upload, draft isolation, publication, real
PDF bytes, public sharing, anonymous read-only viewing, unpublish/archive/delete,
and the original 14 sets remaining intact. A separate anonymous API read after
deletion verified embedded icon, card images and valid PNG posters, not merely
unchanged text. Real development-route checks covered invitation acceptance,
explicit grants, immediate revocation and published-only hiring advertisements.
An empty browser MIME exposed by the chooser was repaired with a known-extension
request hint; raster magic/decoder validation still happens independently on
the server. The scoped dark-mode success-banner contrast was also repaired.

The production bundles built successfully. The whole-project type check still
reports 22 pre-existing diagnostics outside the new catalog/UI implementation;
it must not be described as a clean repository-wide type check.
