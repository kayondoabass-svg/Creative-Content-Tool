# BrightBoard solid-blue theme audit

## Approved scope

Replace BrightBoard's purple branding with **solid blue, no decorative interface
gradients**, in light and dark mode. Preserve layouts, tools, account behaviour,
documents, user-selected content colours and third-party brand marks.

## Areas reviewed and updated

- Shared theme: primary/secondary controls, links, outlines, selections, sidebars,
  cards, borders, popovers, page backgrounds and loading highlights.
- Dark mode: neutral navy/slate surfaces, light-blue accents, theme-aware text on
  primary-colour backgrounds.
- Public pages: landing, advertising landing, features, how it works, pricing,
  resources, blog/article, teaching tips and editor introduction.
- Teacher tools: studio shell, home, files, games/flashcard navigation, prompts,
  generated-content controls, slideshow chrome and export dialogs.
- Account and owner screens: login, signup, verification, billing, dashboards,
  expense accents and fixed activity metric colours.
- Browser theme metadata, installed-app manifest and startup recovery button.
- Locally scoped support-widget style overrides: launcher, header, messages and
  input follow the same light/dark theme, despite the provider's purple defaults.
- Locally managed email template styles and server-rendered public page styles.
  Delivery logic, recipients, authentication and page content were not changed.

The initial inventory found 149 lines naming purple/violet/fuchsia across 28
frontend files. Shared HSL tokens and explicit colour values required additional
review; these counts were not a complete visual-screen count.

## Intentional exceptions

These are content or third-party identity, not the BrightBoard interface theme:

- Instagram's recognised multicolour icon in the landing page and footer.
- Logo Settings colour-scheme choices, including Purple & Teal.
- Flashcard category/card artwork palettes and the teaching word "purple".
- Selectable CV and certificate templates within Teacher Studio.
- Mind-map drawing/template colours, including the vocabulary picture board.
- Coloured learning balloons, mystery-box artwork and selectable spinner palettes.
- Existing uploaded/generated image pixels and saved documents.

These have not been removed or recoloured. BrightboardTV's separate product theme
and the design sandbox are outside this main-site change.

## Verification

Run `node --test scripts/solid-blue-theme.test.cjs` for shared light/dark token
contrast, solid backgrounds, fixed-brand colour regressions, browser branding and
managed email checks. Content exceptions are explicit in the test; this is not a
claim to inspect the colours of every uploaded image or every selectable template.

The regression requires at least 4.5:1 contrast for shared primary, page, card and
secondary text/background pairs in both themes. It is not a full accessibility
certification of every possible component state.

Build and public-page screenshots supplement these source checks. Authentication,
payments and generation logic do not change as part of the recolour.
