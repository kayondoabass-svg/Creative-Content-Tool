#!/usr/bin/env bash
# BrightBoard only. No install, migration, environment rewrite or global restart.
set +x
set -euo pipefail
RELEASE="${1:?Pass the exact approved release revision}"
[[ "$RELEASE" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid release revision."; exit 1; }
cd /var/www/brightboardapp.com
export PATH="/opt/brightboard-node22/bin:$PATH"
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<13))process.exit(1)'
test -f .env
git fetch --quiet origin main
test "$(git rev-parse origin/main)" = "$RELEASE" || { echo "GitHub main changed. Stop and confirm the intended release."; exit 1; }
git cat-file -e "$RELEASE^{commit}"
CURRENT="$(git rev-parse HEAD)"
git merge-base --is-ancestor "$CURRENT" "$RELEASE" || { echo "Local history diverges. No files were reset."; exit 1; }
if ! git diff --quiet "$CURRENT" "$RELEASE" -- package.json; then
  # Only these bundled (not externally installed) accuracy libraries are
  # permitted by this release path. Never run npm install on the shared VPS.
  node --input-type=module - "$CURRENT" "$RELEASE" <<'NODE'
import { execFileSync } from "node:child_process";
const before=JSON.parse(execFileSync("git",["show",process.argv[2]+":package.json"],{encoding:"utf8"}));
const after=JSON.parse(execFileSync("git",["show",process.argv[3]+":package.json"],{encoding:"utf8"}));
const needsUnicode = !!after.dependencies?.["@pdf-lib/fontkit"];
for (const name of ["d3-geo","nspell","@pdf-lib/fontkit"]) { delete before.dependencies?.[name]; delete after.dependencies?.[name]; }
if(JSON.stringify(before)!==JSON.stringify(after)) throw new Error("Unapproved dependency changes. Nothing was reset.");
if (needsUnicode) execFileSync("git", ["cat-file", "-e", process.argv[3]+":dist/unicode-check.cjs"]);
NODE
  git cat-file -e "$RELEASE:dist/accuracy-check.cjs"
fi
umask 077
BACKUP="/root/brightboard-backups/$(date -u +%Y%m%dT%H%M%SZ)-reference-sharing"
mkdir -p "$BACKUP"
printf '%s\n' "$CURRENT" > "$BACKUP/previous-revision"
git diff --binary > "$BACKUP/local-tracked.patch"
cp -p package-lock.json "$BACKUP/package-lock.json"
tar -czf "$BACKUP/previous-runtime.tgz" dist/index.cjs dist/public/index.html
if test -f .release.json; then cp -p .release.json "$BACKUP/release.json"; fi
if test -f catalog-storage.config.json; then cp -p catalog-storage.config.json "$BACKUP/catalog-storage.config.json"; fi
if test -f founder-review-policy.config.json; then cp -p founder-review-policy.config.json "$BACKUP/founder-review-policy.config.json"; fi
git reset --hard "$RELEASE"
# Preserve repaired VPS download addresses while adding only the new bundled
# libraries' lock records. No dependency install is needed.
node --input-type=module - "$BACKUP/package-lock.json" <<'NODE'
import fs from "node:fs";
const previous=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
const released=JSON.parse(fs.readFileSync("package-lock.json","utf8"));
for(const [name,record] of Object.entries(released.packages||{})) {
  if(name && previous.packages?.[name] && previous.packages[name].version===record.version) {
    if(previous.packages[name].resolved) record.resolved=previous.packages[name].resolved;
  }
}
fs.writeFileSync("package-lock.json",JSON.stringify(released,null,2)+"\n",{mode:0o600});
NODE
node --check dist/index.cjs
if test -f dist/accuracy-check.cjs; then node dist/accuracy-check.cjs; fi
if test -f dist/unicode-check.cjs; then node dist/unicode-check.cjs; fi
if test -f dist/pdfExtractWorker.cjs; then
  node --check dist/pdfExtractWorker.cjs
  node scripts/check-pdf-worker.cjs
fi
node scripts/release-manifest.cjs "$RELEASE"
pm2 restart brightboard --interpreter /opt/brightboard-node22/bin/node
node --env-file=.env --input-type=module <<'NODE'
import { spawnSync } from "node:child_process";
const port = process.env.PORT || "5000";
if (!/^\d+$/.test(port)) throw new Error("Invalid BrightBoard port.");
const check = spawnSync(process.execPath, ["scripts/verify-release.cjs", `http://127.0.0.1:${port}`], { stdio: "inherit" });
process.exit(check.status ?? 1);
NODE
pm2 status brightboard
echo "PASS: BrightBoard origin release verified."
echo "Private backup: $BACKUP"
echo "Other websites, database, .env and sharing storage configuration were not changed."
