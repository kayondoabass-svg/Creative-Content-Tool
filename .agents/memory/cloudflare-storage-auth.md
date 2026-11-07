---
name: Cloudflare storage authorization
description: Distinguish valid tokens from account-scoped storage permissions when configuring BrightBoard sharing.
---

A successful Cloudflare token-verification response does not establish access to D1, R2 or Workers.

**Why:** Token verification accepted an active credential while storage and Workers endpoints rejected it. The token had correct Edit permissions but a future activation date; verification still called it active. Account discovery was also denied.

**How to apply:** Inspect the verification response's `not_before` and `expires_on` against current time before assuming a permission problem. Confirm the intended Cloudflare Account ID and account-resource restrictions, then check the actual required service endpoints. Do not infer access from token status alone or repeatedly reconnect a management connection whose requested scopes exclude storage.

## R2 backup-client compatibility
Read access is not a successful backup test; verify an upload and download with the exact client used for archiving before deleting local logs.

**Why:** On the shared Ubuntu VPS, distro rclone v1.60.1-DEV could list the private bucket but uploads returned HTTP 501 with bucket-scoped read/write credentials. An isolated official v1.76.0 binary passed upload and download with the same configuration. The precise cause of the older client's failure was not established.

**How to apply:** Use the verified BrightBoard-only backup binary rather than replacing shared system tools or broadening credentials. Keep archive credentials private and scoped to the log bucket, separate from sharing-deployment credentials.
