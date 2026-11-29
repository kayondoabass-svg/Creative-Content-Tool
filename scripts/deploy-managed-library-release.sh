#!/usr/bin/env bash
# Prepare the private catalog BEFORE switching BrightBoard's app. Other sites
# and the existing sharing Worker/database/bucket are never touched.
set +x
set -euo pipefail
RELEASE="${1:?Pass the approved combined release revision}"
[[ "$RELEASE" =~ ^[a-f0-9]{40}$ ]] || { echo "Invalid release revision."; exit 1; }
cd /var/www/brightboardapp.com
export PATH="/opt/brightboard-node22/bin:$PATH"
test -f .env
git fetch --quiet origin main
test "$(git rev-parse origin/main)" = "$RELEASE" || { echo "GitHub main changed; confirm the release."; exit 1; }
git merge-base --is-ancestor HEAD "$RELEASE" || { echo "Local history diverges. Nothing was reset."; exit 1; }
umask 077
STAGING="/root/brightboard-backups/$(date -u +%Y%m%dT%H%M%SZ)-catalog-setup"
mkdir -p "$STAGING/dist"
for file in catalog-deploy.mjs catalog-worker.mjs catalog-schema.json; do
  git show "$RELEASE:dist/$file" > "$STAGING/dist/$file"
done
git show "$RELEASE:scripts/deploy-reference-release.sh" > "$STAGING/deploy-site.sh"
if test -f catalog-storage.config.json; then
  cp -p catalog-storage.config.json "$STAGING/previous-catalog-storage.config.json"
  cp -p catalog-storage.config.json "$STAGING/catalog-storage.config.json"
fi
# Only this process consumes the existing secrets file, without printing values.
(
  cd "$STAGING"
  env -u DATABASE_URL node --env-file=/var/www/brightboardapp.com/.env dist/catalog-deploy.mjs --production --check-only
  env -u DATABASE_URL node --env-file=/var/www/brightboardapp.com/.env dist/catalog-deploy.mjs --production --apply --save-config
)
cp -p "$STAGING/catalog-storage.config.json" catalog-storage.config.json.next
mv catalog-storage.config.json.next catalog-storage.config.json
bash "$STAGING/deploy-site.sh" "$RELEASE"
echo "Private catalog setup backup: $STAGING"
