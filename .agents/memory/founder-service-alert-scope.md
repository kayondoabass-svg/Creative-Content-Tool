---
name: Founder service alert scope
description: The founder's approved memory-failure and exhausted-API-credit notification requirements.
---

The founder wants private email notifications for server memory failures and
generation attempts rejected because API credit is exhausted. Both alert types
were explicitly approved for implementation. Repeated failures should not flood
the inbox; generic rate limits must not be presented as proof of exhausted credit.

**Why:** The user asked not to be left without notice when these failures stop
generation.

**How to apply:** Keep alerts founder-only and distinguish implementation,
deployment, monitor activation and actual email acceptance. An app-process
callback alone cannot notify after that same process has died. Do not change
the approved footer, image settings, or shared-VPS app memory cap as part of
alert work.
