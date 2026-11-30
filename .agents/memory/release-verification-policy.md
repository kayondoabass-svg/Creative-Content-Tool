---
name: Release verification policy
description: Distinguish origin identity checks, public verification, and protected probes without weakening Cloudflare.
---

A successful build or PM2 restart is not evidence that customers received the
release. Keep origin identity and public delivery as separate outcomes; blocked
public checks must not be described as successful public rollout.

**Why:** The external VPS release process previously reported success without
confirming which build was running. Cloudflare can legitimately prevent automated
public probes even when an authenticated origin check succeeds.

**How to apply:** Preserve Cloudflare protection and the existing VPS/PM2
environment. Use read-only origin checks over trusted SSH, and report public
protection blocks explicitly. Set deployment credentials in GitHub Actions'
secure settings, never chat or source; workspace secrets are a different store.

## Cloudflare HTML injection

For a main-site fix release, retain the previous hashed browser assets when
adding new ones; switch the entry HTML only after the new assets are present.

**Why:** already-open tabs can still request the previous build's lazy chunks.
Deleting those assets during a release can break otherwise valid sessions.

**How to apply:** use additive asset copies for selective releases, and keep
standalone TV/Editor downloads outside unrelated main-site fix payloads.

Cloudflare Web Analytics can inject its beacon script and one extra newline into
responses requested with `Accept: text/html`, while wildcard requests return the
original HTML. A strict public HTML checksum can therefore fail even when the
running revision and JavaScript/CSS assets are correct.

**Why:** this behaviour was confirmed on the main app, TV and guide pages during
a public release check; removing only that known injection made the remaining
HTML match the release exactly.

**How to apply:** preserve Cloudflare protection and analytics settings. Compare
the running revision and asset hashes, and explicitly disclose any narrowly
scoped normalization of the single known Cloudflare beacon plus its added
newline. Never ignore arbitrary scripts or arbitrary HTML differences. The
existing strict checker does not perform this normalization. Include this
edge-injected analytics script when reviewing browser tracking/privacy notices,
even though it is not in the repository's HTML.

BrightboardTV must distinguish the running build, the build deployed on its own
server, and the latest downloadable GitHub release. Updates remain explicit and
must preserve the editor's unsaved-work protection.

**Why:** Correct public release downloads coexisted with an older hosted editor.
Refreshing a browser cannot install code that its server has not deployed, and
one package version can identify multiple development/hosted builds.

**How to apply:** Show both package version and independent source build identity.
Do not expose private repository history through standalone metadata. A version
check must not reload, activate a waiting worker, or clear lesson storage. Before
an explicit reload, save and recheck any edits made during update preparation.

Credential-free release checks must remain independent of database/bootstrap
initialization; do not pass production database credentials merely to run an
image-rendering regression.

**Why:** A planner-path check passed in the configured workspace but failed in
the clean release environment before it reached its assertions, because importing
the HTTP route module also initialized the database.

**How to apply:** Exercise the actual generation branch at its focused module
boundary with the existing provider injected. Keep the production route linked
to that same implementation and retain credential-free staged-release testing.
