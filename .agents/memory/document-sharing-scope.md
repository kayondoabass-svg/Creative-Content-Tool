---
name: Document sharing scope
description: User requirements for account-authenticated sharing across BrightBoard document tools.
---

The user selected “All BrightBoard documents” for sharing, not Editor-only or Editor plus BrightboardTV.

**Why:** The user explicitly chose the broadest scope after requesting a plan.

**How to apply:** Scope sharing across the teaching tools, Teacher Studio, BrightboardTV and BrightBoard Editor. Each document type needs appropriate previews and editable formats; do not imply every exported file has an editable source.

The user requested complete-project sharing using a URL and unique QR when a new edit is made, with owner-controlled read-only access or requests for edit permission. The updated requirement is that recipients can view link-shared documents without signing in; editing requires signup or sign-in and owner-approved permission. Invited-only documents must remain private.

**Why:** The user changed the earlier authentication-for-viewing requirement to a Canva/Wordwall-style view-first, authenticate-to-edit flow.

**How to apply:** Preserve the document and revision destination through sign-in and signup/verification, enforce owner-approved editing permissions, and distinguish existing accounts from authenticated sessions. Do not silently make existing private shares public. The user approved stable project links plus unique URLs and QR codes for explicitly published revisions, rather than publishing every keystroke.

Shared published documents have a separate retention policy from the 24-hour recent-generation history and must not silently expire with that history.

**Why:** The user approved the sharing plan, including durable complete snapshots and preserved older versions; automatic generation-history deletion would break those shared links.

**How to apply:** Keep intentionally published copies until the owner deletes them, distinguish link access expiry from data deletion, and keep free storage bounded with explicit limits.

Use Cloudflare R2 for shared project snapshots and attachments, with D1 for the new sharing system's ownership, permissions, invitations, requests and revision references.

**Why:** The user explicitly selected “R2 + D1 sharing” after clarifying that they expect sharing storage on their Cloudflare account.

**How to apply:** Keep R2 private and mediate access through permission-checked BrightBoard routes; anonymous viewing must be limited to documents explicitly shared for link access. Apply this choice only to new sharing; do not migrate or replace existing account, BrightboardTV relay, remote-control or lesson-storage infrastructure. Do not call the earlier PostgreSQL-backed sharing release Cloudflare-backed.

Use new BrightBoard-specific Cloudflare credentials, not the existing AfroAI credentials.

**Why:** The user clarified that the earlier VPS credentials belong to AfroAI, not BrightBoard, and said they will create new ones.

**How to apply:** Keep AfroAI credentials and resources unchanged. Collect new credentials through secure secret entry, never chat or screenshots.

Treat server publication and successful link/QR presentation as separate outcomes. Before retrying an apparently failed share, check whether it already exists.

**Why:** a mobile browser reproduced a successful document creation followed by a native-select DOM failure while the dialog switched to its ready screen. The saved share survived even though the page appeared broken; blind retries could create duplicates.

**How to apply:** exercise the publish-to-ready transition and close/reopen in a real mobile-sized browser. Keep snapshot preparation bounded, and do not let a QR-only failure discard a successfully created URL.
