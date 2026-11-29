---
name: Founder flashcard management
description: User requirements for founder/staff flashcard uploads, hiring and combined release.
---

The founder wants to add/delete flashcards, customize set icons, upload cartoon
or real-life images, and add/remove staff with upload access. They reiterated
that they had already requested a hiring/access-management area. Shared
flashcards should open directly as designed.

**Why:** The user wants to maintain the classroom library without code changes
and delegate uploads without sharing founder access.

**How to apply:** Review/reuse existing hiring and access work before adding
anything. Keep staff grants distinct from founder privileges and job postings.
The user requested Cloudflare storage and one combined release with the
solid-blue theme after the plan is approved and the functionality is built;
do not publish those changes separately.

Ordinary users should not see the library-management page or its navigation links.
Show management only to the founder and staff explicitly invited/authorized by the
founder; keep the public flashcard collection available to everyone.

**Why:** The user said management is unnecessary for usual users and should appear
only for the founder and people they hire.

**How to apply:** Gate every management entry point by current library grants, not
merely login or a job application. Preserve invitation acceptance without exposing
editing tools before acceptance, and preserve founder-only staff/hiring controls.

The user also requested clickable generation expenses with preview and downloads
of the actual saved output for founder-only error diagnosis; “others should not.”
Include that feature in the same combined release, not staff privileges.

**Why:** The founder has encountered generation errors and wants to download
affected output to submit for troubleshooting.

**How to apply:** Keep ordinary user isolation intact and add a separate audited
founder boundary with transparent human-review disclosures. Preserve the existing
retention limit rather than keeping customer output indefinitely.

The user explicitly approved simplifying troubleshooting to founder-only access,
without an approval-file gate or per-result creator permission. The founder can
inspect other users' available saved generations to diagnose errors.

**Why:** The user said the intention was simply to see errors and fix them, and
the extra activation workflow made that unnecessarily long.

**How to apply:** Preserve current server-verified founder checks, ordinary account
isolation, transparent disclosure, private downloads, access audits and the 24-hour
retention limit. Do not equate founder access with a legal-compliance guarantee or
restore expired records.
