---
name: VPS deploy pattern
description: Safe deploy command for brightboardapp.com VPS; pitfalls to avoid
---

## Shared VPS scope
The user has three sites on one VPS. Work on BrightBoard only; do not restart all PM2 apps, restart the shared PM2 service, reboot the VPS, or change the other sites as part of BrightBoard deployment.

For authentication and account-reporting investigations, preserve the existing BrightBoard infrastructure and data; build corrections on top rather than deleting or replacing them.

This preservation rule also applies to sharing, worksheet and legal-document corrections: add missing behaviour without replacing existing databases, authentication, storage or BrightboardTV remote-control infrastructure.

**Why:** the user repeated “Dont delete existing infrastructure and fix the missing” while requesting the sharing/worksheet fixes and policy update.

**Why:** the user explicitly repeated this constraint when requesting investigation of signup totals and expenses after the AfroAI Auth change.

**Why:** The user explicitly repeated that three sites share this VPS. An Ubuntu package installation also reported automatically restarting the shared PM2 service.

**How to apply:** Target the named BrightBoard process and its own files, logs, and storage credentials. Before system package operations, account for automatic service restarts. Avoid global `pm2 flush`; other sites' logs must remain untouched.

## Deploy command (always use this)
For a selective release, do not build from workspace main if it also contains unapproved work. Automatic checkpoints can already have committed that work locally.

**Why:** the user approved an owner-reporting-only release while legal review drafts were deliberately kept out of production.

**How to apply:** prepare from the last confirmed pushed baseline plus an explicit source-file allowlist, build the matching frontend separately, and verify the payload excludes unapproved changes. Preparing a package does not authorise pushing or deployment.

A selective push can advance GitHub main without including local checkpoint commits. Never force-push the workspace branch to resolve that divergence: preserve unapproved work and integrate the approved release before a later push.

```bash
cd /var/www/brightboardapp.com && git fetch origin main && git reset --hard origin/main && npm install --omit=dev --ignore-scripts --no-audit && pm2 restart brightboard
```

**Why:** `git pull` aborts when local dist/ files differ from remote. `git reset --hard` forces the working tree to match remote regardless of local changes or untracked files.

**Why:** Never use `pm2 restart --update-env` — it resets environment variables.

## dist/ is committed to git
The built `dist/` folder (dist/index.cjs, dist/public/) is committed to the repo so the VPS never needs a build step. After any code change on Replit: build locally → checkpoint auto-commits → VPS pulls.

## VPS specs and swap
- 1 vCPU, 1 GB RAM — OOM kills npm install without swap
- 2 GB swapfile active at /swapfile (already set up)
- Use `--ignore-scripts --no-audit` to skip fluent-ffmpeg post-install hang

Founder-provided VPS diagnostics dated 2026-11-30 UTC show that the founder changed BrightBoard's external PM2 memory-restart threshold to 600 MiB and Node's old-space heap limit to 512 MiB. These supersede the earlier 300 MiB / 280 MiB limits; do not automatically restore the old settings.

**Why:** The founder reported fixing the server and supplied PM2 output confirming the new settings after memory-limit restarts. These external settings are not reliably discoverable from repository configuration. Other websites still share the small VPS.

**How to apply:** Preserve the founder's installed settings during future releases; ask before changing resource allocation further. Continue bounding native image/document working memory and queued work, preserve requested paid pixel dimensions, and distinguish interrupted work from missing or expired saved creations. Increased limits and healthy idle readings do not establish high-resolution workload safety.

## node_modules corruption
If npm install fails with ENOTEMPTY, run:
```bash
find node_modules -depth -type d -name '.*-????????' -exec rm -rf -- {} +
npm install --omit=dev --ignore-scripts --no-audit
```

**Why:** Scoped dependencies can place stale installer folders more than three
levels down. A depth-limited cleanup misses those folders and repeats ENOTEMPTY.
Search all levels inside node_modules only; do not delete unrelated application
files or suppress cleanup errors.

## pm2 logs flood base64
pm2 logs output floods terminal with base64 image data. Use `--nostream` and `--lines N`. Press `q` or Ctrl+C to escape if stuck.

## Archived sparse logs
Do not mistake a sparse log's logical length for local disk consumption, or archive its cleared prefix as original history. Keep the verified R2 archive as the source for reclaimed entries.

**Why:** The user confirmed successful checksum-verified archiving followed by targeted hole punching: BrightBoard's output log retained its length and recent entries while actual storage fell to about 21 MB. This avoided restarting any of the three shared-VPS sites.

**How to apply:** Measure actual usage with `du` and `df`; cleared ranges read as zero bytes. Future archiving must track verified ranges, handle rotation, preserve new entries, and never clear unverified bytes. A one-off archive does not establish automatic rotation or scheduled backups.

## pm2 flush
Do not run global `pm2 flush` on this shared VPS. Distinguish old errors by timestamps and bounded log reads; get approval before clearing any BrightBoard-specific logs.

## Replit package-firewall URLs in package-lock.json
After running `npm install` on Replit, check `package-lock.json` for `http://package-firewall.replit.internal/npm/` URLs and rewrite them to `https://registry.npmjs.org/` before pushing to GitHub.

**Why:** Replit's internal npm proxy writes `package-firewall.replit.internal` resolved URLs into `package-lock.json`, which fail with `ENOTFOUND` when the external VPS runs `npm install`.

**How to apply:** Whenever `package-lock.json` changes on Replit, rewrite `http://package-firewall.replit.internal/npm/` to `https://registry.npmjs.org/` before committing and pushing.

## PM2 "Process not found" recovery
If `pm2 restart brightboard` says "Process not found" (process list lost after hard crash), start fresh with:
```bash
pm2 start dist/index.cjs --name brightboard --node-args="--env-file=.env" && pm2 save
```
Then if a ghost duplicate appears (two entries), delete the old one: `pm2 delete 0 && pm2 save`.
**Why:** Plain `pm2 start dist/index.cjs --name brightboard` launches without env vars → DATABASE_URL crash. The `--node-args="--env-file=.env"` flag (Node 20 native) loads the .env file automatically.
