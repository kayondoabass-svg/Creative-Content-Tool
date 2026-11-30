# Lesson quality: implementation and acceptance

## Reuse, not replacement

The two presentation image inputs were consolidated in the existing prompt
form. The common image reader, lifecycle guards and selected reference state
remain in use. PDF extraction and its partial-reading consent, private saved
branding, exact-logo placement and intentional one/four mind-map slots remain
separate capabilities.

Existing classroom posters, calendar sequences, the accuracy engine, shared
illustration settings, image slots, owner-scoped jobs and founder alerts were
extended or reused. No new provider, queue, monitor, public dashboard, database
replacement or footer change was introduced.

## Shipped behavior

- The existing number-poster specification supports exact object-counting
  boards from 0–20, with a reviewed bank of countable object subjects. Zero has
  no object slots. Number-name charts still support the inclusive 0–100 range.
- Consecutive English alphabet subsets retain their requested coverage.
  Optional initial sounds apply to the reviewed everyday example-word bank,
  using an explicitly labelled British-English scope, not letter names.
- Real-life and 3D alphabet cells retain generated subject artwork. A bounded
  contact-sheet review checks assigned subjects, unwanted writing and selected
  style; counting photographs additionally require a single target object.
  At most two rejected alphabet cells receive one repair attempt, retaining
  successful cells and the original job deadline. Unavailable review does not
  silently become a passing result. Automated review remains fallible.
- Generic non-edit image requests are planned before raster generation.
  Supported precision resources use existing renderers; simple requested text
  uses software composition. Ordinary creative artwork remains supported.
  Explicit reference edits retain their separate, uncertified path.
- Country maps use the installed Natural Earth geometry and geographic label
  coordinates with its projection. Missing/nonfinite coordinates cannot become
  default centre pins; duplicate country identities are rejected. Label
  callouts preserve their source point while avoiding overlapping country names.
- The existing accuracy report now carries selected settings, actual asset
  dimensions/MIME/identities, a scoped review record and a content-version
  signature. This signature detects stale review state; it is not an
  authorization mechanism. Existing private ownership remains authoritative.
- Downloads preserve native PNG/JPEG bytes and correct file extensions.
  PowerPoint keeps native teaching text and fits portrait charts into slide
  boxes without stretching. Software captioning preserves the requested final
  image edge. Mind-map image exports use selected supported output dimensions.
- Studio report/template PDFs embed a bundled, licensed Unicode font instead
  of stripping accents or substituting question marks. Unsupported glyphs or
  unverified RTL layouts report actionable limitations, not altered words.
  Oversized fields/pages fail explicitly rather than silently losing content.
- Result-linked feedback reuses Contact. Only the creation ID is prefilled;
  prompts, attachments and generated documents are not automatically included.

## Evidence and limits

Deterministic, recorded-provider and file-byte tests cover counting including
zero, missing unit artwork, bounded ranges, letter subsets and phonics
exceptions, malformed visual reviews, geographic bounds and finite numbers,
canonical entry/sequence tampering, edited review state, actual dimensions/MIME,
worksheet figure identity and supported PDF text extraction.

Representative PNGs and a synthetic browser fixture are generated under the
ignored `generated-artifacts/lesson-quality/` directory. The photo-style tests
use synthetic image bytes and recorded reviewers. They are not evidence that a
live model rendered or understood a photograph correctly.

The production build is additive and retains TV/media assets. Existing
unrelated project-wide TypeScript errors remain separately tracked; no new
diagnostics were present in the changed source at the implementation checkpoint.

The browser acceptance report must distinguish intercepted synthetic accounts
and results from real sign-in, production data and live model generation.
No paid-provider evaluation or external VPS rollout is implied by local
fixtures, a passing build, a server restart or a successful download.

Implementation checkpoint:
- The final focused regression pass had 38 passing tests. Earlier broad
  regression failures were corrected and their affected suites rerun.
  A subsequent download-path regression covers saved nested mind-map options:
  HD creates a 2160×1872 canvas, 4K creates 3840×3328, and legacy documents retain
  their explicit quality or historical double-size behavior. It executes the
  same renderer/encoder/download function as the UI, with synthetic browser
  adapters, rather than only checking the dimension helper.
- The additive release build and compiled production accuracy check passed.
  The project-wide type check still reports 20 pre-existing errors.
- One synthetic desktop/mobile browser journey verified a sole replaceable
  reference input, separate PDF input, saved-version review status, private
  feedback prefill and a UI-downloaded PowerPoint. Its editable text retained
  accents/IPA; the embedded PNG was byte-identical at 3840×1827, with matching
  picture-frame aspect ratio.
- A synthetic 26-cell/four-image photograph fixture completed with a 160MB
  JavaScript heap limit and peak worker RSS of 275724KB (about 269MiB). This is
  narrowly below the 300MB process cap, not proof that the full production app
  or high-entropy live provider results fit. Existing admission, exclusivity,
  deadlines and failure alerts remain necessary. The cap was not raised.
- No live provider charge, real account generation, email submission, GitHub
  push or VPS rollout formed part of these checks. The pending-file/account
  race was source-guarded but was not reproduced in the browser run.

## Release boundaries

Do not use the legacy Push to GitHub workflow: its ordinary build can remove
required prebuilt assets and its branch may not match the remote. Use the
existing scoped release procedure after review. This work alone does not prove
that GitHub, the VPS origin or public cached delivery has updated.

Keep the approved footer, privacy/retention rules, shared-VPS process cap,
reference intent and all existing style/quality controls unchanged. Legacy
saved resources remain accessible and are not silently regenerated or given
new certification.
