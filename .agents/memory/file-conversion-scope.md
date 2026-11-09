---
name: File conversion scope
description: Why large-file processing is local and PDF presentation modes remain explicit.
---
Keep full file-tool processing local to the browser, with sharing remaining an explicit upload through the existing permission system. Preserve existing server routes for compatibility rather than deleting them.

**Why:** The user's roughly 10 MB illustrated PDFs and roughly 20 MB merge reached the server-request timeout even though tiny production health, merge and compression checks passed. Tiny fixtures alone did not represent their workload.

**How to apply:** Validate real-sized files and multiple content types, preserve source files and previous successful results on errors, and expose progress and cancellation across all tools. Do not treat a successful HTTP health check as proof that large uploads work.

PDF-to-PowerPoint should offer page-preserving image slides and a separately labelled editable-text mode. Do not silently omit scanned pages or truncate long documents to a fixed subset.

**Why:** Illustrated educational readers need their pictures and page layout, which text extraction cannot preserve. The user also emphasized that solutions must work for users generally, not just their one sample.

**How to apply:** Keep limits explicit and reject the entire operation when a limit is exceeded. Describe image slides as non-editable text and text-mode output as reflowed. Report compression size honestly; already-compressed scans may not shrink.
