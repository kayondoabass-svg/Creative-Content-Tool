# Classroom precision tools

This release extends existing generation, private saving, sharing and export.
No account, document, tool or external service is removed or migrated.

## Try these requests

- Educational Image: “Make a country map highlighting Uganda and Vietnam.”
- Educational Image: “Make a days of the week wheel.” Seven complete names are
  typeset in calendar order without an image-model call.
- Educational Image: “Make an image about months of the year.” Twelve complete
  names are typeset from calendar data, not painted by a model.
- Educational Image: “Make a Gregorian calendar for February 2028, starting
  Monday. Mark 29 February as Class reading day.”
- Lesson Slides: “Explain multiplying 7 by 8. Use the precision calculator for
  the worked calculation, with pupil-friendly explanations.”
- Worksheet: “Create a writing worksheet using a February 2028 calendar.
  Include its computed calendar as a precision figure.”
- Educational Image: “Create a labelled forest illustration. Headline:
  Forest habitats. Caption: A habitat provides food, water and shelter.”

AI still interprets natural-language requests. The algorithms themselves do not
need a model API. Authenticated clients can call `POST /api/accuracy/compute`
with a supported specification, for example:

```json
{"kind":"calendar","year":2028,"month":2,"weekStartsOn":1,"locale":"en-GB","events":[]}
```

The endpoint uses the existing authenticated session and rate limit. It returns
a PNG plus specification, source notes and computed values; it does not save
or publish a document by itself.

## Supported boundaries

- Number charts: explicit ascending inclusive whole-number ranges within 0–100,
  including “i need an image about numbers from 1-20”. Ranges are interpreted
  before arithmetic routing. Negative/decimal ranges, skipped numbers and
  intentionally partial alphabets require a separate specification.
- English alphabet charts: fixed A–Z, upper/lower/both case, exactly one reviewed
  word and associated line illustration per entry. Four-image variations change
  the presentation, not the alphabet. Subject area may select the Grade 4
  Social Studies starter bank with explicit symbol definitions. This is editorial
  vocabulary, not accreditation or a substitute for a local curriculum.
- The chart is software-composed into the exported PNG, not overlaid only in the
  browser. Real-life requests a separate generated photo-style picture for every
  alphabet entry; 3D requests dimensional artwork, not shaded paper. Pictures are
  not dictionary-certified and require teacher review. Number/calendar/computed
  diagrams retain software-rendered facts over generated decorative backgrounds.
  HD and 4K size the completed download, including a four-image grid, rather than
  four separate 4K canvases. Per-entry artwork is reused only within the same
  generation request; exact brand originals never go to an image model.
- Native provider requests use `generationConfig.imageConfig.imageSize` with
  capable models for HD/4K, ignore thought/draft images and check actual dimensions.
  A failed paid-resolution request fails explicitly instead of saving a 1K
  substitute. Provider calls share a three-request limit, bounded response-body
  timeouts and cancellation. A photo alphabet may require 26 image generations.
- Slides, storyboards and mindmaps carry the selected image options through
  precision and ordinary illustration paths. Worksheets respect their image
  switch and explicit real-photo wording; they do not invent a paid-quality
  setting that their form does not have. An A–D slide is not replaced by a whole
  fixed A–Z bank: its own text/examples and ordinary object illustrations remain.
- PowerPoint retains original PNG/JPEG image dimensions and bytes, correcting a
  mislabeled MIME type when needed. It no longer silently re-encodes at 900 pixels.
  High-resolution photographic illustrations may be saved as high-quality JPEG
  at the same native dimensions to bound multi-slide memory/storage; computed
  charts keep lossless PNG and its crisp text.
  Existing low-resolution pictures must be regenerated; export does not add
  photographic detail or upscale an old file into genuine 4K.
- Explicit reference edits preserve the original edit workflow and are not
  presented as checked charts. Content/style reference analysis does not override
  the explicit original number/alphabet request. Unsupported subject/language
  banks return actionable clarification instead of fabricated labelled artwork.

- Exact rational arithmetic: bounded numeric expressions with addition,
  subtraction, multiplication, division, parentheses and integer powers -12
  through 12. No symbolic algebra, functions, arbitrary code or units inference.
- Gregorian calendars: explicit years 1600–2400 and months 1–12, Monday/Sunday
  week starts, locale-aware labels and at most 12 supplied event labels.
  Holidays are not independently verified. Relative “today” uses an explicitly
  disclosed UTC assumption unless the teacher supplies a local date/timezone.
- Geography: bundled Natural Earth 1:110m country outlines, at most 12
  countries per figure. Unknown codes are rejected. Small islands/states,
  city/street maps, rivers and historical boundaries are not supported.
  Boundary source and disputed-area limitations are disclosed.
- Dictionary: local US English Hunspell snapshot. Other languages/variants
  are preserved and explicitly reported as unchecked. Warnings are suggestions;
  names and terms are not silently changed. Not a grammar or factual checker.
- Calendar vocabulary: recognized days-of-week and month-name posters/wheels
  use local Intl/CLDR names and deterministic text rendering, including when used
  as slide or worksheet illustrations. Four-image layout and exact-logo
  compositing remain supported. This produces a clear precision diagram, not a
  promise of photorealistic AI art with flawless lettering.
- Labels: requested headlines/captions on new labelled artwork are composited
  as text into the downloadable PNG. Generated background art is still AI output
  and cannot be guaranteed completely free of incidental malformed lettering.

## Actual validation, not universal certification

Recognized arithmetic assertions, simple numeric question/answer pairs and
English weekday + ISO-date assertions are checked before saving. Known
incorrect supported answers fail explicitly. False arithmetic statements with
correct false answer keys remain valid exercises. Word problems, prose facts,
grammar, arbitrary date formats and all visual elements are not certified.
Existing exercise, slide, reference and ownership checks remain in force.

Computed slide figures use existing image fields for preview, PPT and TV.
Worksheet figures are shown in the viewer and appended to PDF/JPEG exports.
Saved JSON carries figures, specifications and an accuracy report through the
existing share flow. Student worksheet math figures do not print their computed
answer; the result remains available in structured metadata for answer-key use.

## Deployment and recovery

Use the scoped release script and the exact reviewed revision. The two new
libraries are bundled into the compiled server; no npm install runs on the VPS.
Reference data is installed inside the project, not fetched per teacher request.
The pre-restart production smoke check checks dictionary, map, arithmetic,
calendar and rasterization without calling any model API.
It checks those components and the deterministic weekday path, not every natural
language interpretation or every pixel of an arbitrary image.

## Known gaps: do not call these verified

The dictionary sees structured text, not text inside a PNG. There is no general
OCR-plus-layout validation of arbitrary generated images. Explicit reference
image edits retain their existing editing path and do not become verified
calendar diagrams automatically. Arbitrary regional languages, geography topics
outside the country dataset and interpretation of word problems still need
review. Existing saved inaccurate images are not rewritten or silently replaced.

Existing BrightBoard private backups and release-verification safeguards apply.
Only the named BrightBoard PM2 process restarts. Other websites, authentication,
database schema, storage settings, fonts and advertising settings are unchanged.
