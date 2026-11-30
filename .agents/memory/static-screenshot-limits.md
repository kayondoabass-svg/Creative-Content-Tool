---
name: Static screenshot limits
description: Avoid mistaking offscreen lazy-image placeholders in static captures for broken assets.
---

Full-page static captures do not necessarily trigger loading of images outside the initial viewport. URL fragments also may not scroll when the target section mounts after an asynchronous app-loading state.

**Why:** Captures of BrightBoard's landing page showed blank lazy-image panels despite the same assets rendering within the viewport and returning valid image responses. Fragment URLs captured the top of the page rather than the requested section.

**How to apply:** Do not repeatedly take static captures expecting them to scroll or load offscreen images. Use a browser that can scroll after the page mounts for visual verification, or validate asset responses and state clearly what the static capture actually checked.

Local signed-in layout fixtures can verify real component geometry with mocked
account data, but they do not establish that a real production session received
the same layout or that live authorization works.

**Why:** Origin checks certify delivery, not authenticated geometry or behavior.
Mocked account data also does not exercise real sign-in or permissions.

**How to apply:** Separate served-build evidence, fixture geometry and real
session evidence in completion reports. In headless virtual-time captures,
animation-frame callbacks can remain suspended; missing fixture measurements
alone are not proof the application failed.