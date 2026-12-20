---
version: alpha
name: Sonoran Monograph
description: Archival scientific monograph and Swiss instrument design system for the ASU Public Research Discovery Atlas.
---

## Overview

A National Academy of Sciences archival monograph plate printed on matte Sonoran limestone stock (`#F6F3EC`), paired with an obsidian-slate observatory marginalia workbench (`#111214`) and Swiss hairline instrument rulings.

The screen is treated as a bound scientific plate and live research ledger — not a SaaS marketing dashboard. Primary scholarly portfolios (funding, federal grants, granted U.S. patents, Skysong Innovations IP, publications, Faculty Excellence awards, national academies, editorial and governance boards, and public CVs) are arranged on unboxed matte paper separated strictly by `1px` graphite hairlines, tabular `Geist Mono` figures, and generous negative space. When the user invokes **Atlas AI**, the assistant appears as a dark obsidian marginalia column alongside the plate so human scholarly evidence and grounded RAG/SQL synthesis remain optically distinct at a glance.

All views strictly enforce the **Public Data Firewall**: Nexus Research Roster, internal user tables, credentials, and hidden non-public inventor emails are excluded from every UI surface and read-only SQL query.

## Colors

A single-ink-plus-punctuation palette engineered for high-legibility archival reading on light limestone paper and zero-glare synthesis in the dark obsidian marginalia pane.

```yaml
colors:
  primary: "#181817"
  secondary: "#54534E"
  tertiary: "#8C1D40"
  neutral: "#F6F3EC"
  surface: "#EFECE3"
  muted: "#65635D"
  rule: "#D6D1C6"
  on-tertiary: "#FFFFFF"
  confirmed: "#1F6B36"
  ip-blue: "#0F52BA"
  possible: "#8F5100"
  obsidian: "#111214"
  obsidian-surface: "#191B1F"
  obsidian-ink: "#F2EFE9"
  obsidian-secondary: "#A8A69E"
  obsidian-rule: "#2B2D33"
  obsidian-maroon: "#F06A93"
  obsidian-confirmed: "#52C478"
  obsidian-ip: "#64A6FF"
  obsidian-possible: "#F5B041"
```

- **Neutral Paper (`{colors.neutral}`):** Warm matte Sonoran limestone stock for every primary canvas. Never use clinical `#FFFFFF` as a full-viewport background.
- **Surface (`{colors.surface}`):** One subtle tonal step darker than paper, used only for recessed table headers, snippet wells, or active row highlights — never stacked inside bordered cards.
- **Primary Ink (`{colors.primary}`):** Warm graphite charcoal carrying all headlines, body prose, diagram outlines, and hairline primary actions.
- **Secondary & Muted Ink (`{colors.secondary}`, `{colors.muted}`):** Graphite slate for affiliations, captions, and `YYYY-MM-DD` metadata.
- **Sonoran Maroon (`{colors.tertiary}`):** Reserved strictly for the single primary interactive action per screen, the lead scientific corridor inside data diagrams (`883` co-authored papers), and active plate index tags. Scarcity outside diagrams gives its presence inside data visual authority.
- **Obsidian (`{colors.obsidian}`):** Deep warm slate reserved for the **Atlas AI Marginalia Column**, read-only SQL execution traces, and dark observatory mode.
- **Provenance Punctuation (`confirmed`, `ip-blue`, `possible`):** Used solely as tiny `6px` status dots or inline mono tags to distinguish confirmed multi-source matches, licensable Skysong IP cases, and possible fuzzy matches without turning the interface into a rainbow pill wall.

## Typography

Three disciplined families with strict functional boundaries: **Newsreader** for scholarly voice, **Geist** for UI clarity, and **Geist Mono** for tabular verification data.

```yaml
typography:
  display-plate:
    fontFamily: Newsreader
    fontSize: 44px
    fontWeight: "500"
    lineHeight: 48px
    letterSpacing: -0.025em
  headline-lg:
    fontFamily: Newsreader
    fontSize: 30px
    fontWeight: "500"
    lineHeight: 36px
    letterSpacing: -0.02em
  headline-md:
    fontFamily: Newsreader
    fontSize: 22px
    fontWeight: "500"
    lineHeight: 28px
    letterSpacing: -0.015em
  ui-heading:
    fontFamily: Geist
    fontSize: 15px
    fontWeight: "600"
    lineHeight: 20px
    letterSpacing: -0.01em
  body-md:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: "400"
    lineHeight: 22px
  body-sm:
    fontFamily: Geist
    fontSize: 12px
    fontWeight: "400"
    lineHeight: 18px
  data-mono:
    fontFamily: Geist Mono
    fontSize: 12px
    fontWeight: "500"
    lineHeight: 17px
    fontFeature: '"tnum"'
  folio-caps:
    fontFamily: Geist Mono
    fontSize: 10px
    fontWeight: "600"
    lineHeight: 14px
    letterSpacing: 0.08em
```

- **Newsreader** is set exclusively at `Regular` (400) or `Medium` (500) — never `Bold` or `Black` — preserving the composure of a university press monograph.
- **Geist** handles navigation, form controls, filter tabs, and multi-line descriptive prose.
- **Geist Mono** carries every financial figure (`$167.0M`), patent number (`US 10,435,311`), Skysong case code (`M20-152P^`), DOI, `YYYY-MM-DD` capture date, and SQL trace with tabular numeral alignment (`tnum`).

## Layout

An architectural 12-column blueprint rhythm bounded by quiet outer margins, continuous `1px` hairlines (`{colors.rule}`), and subtle `+` registration crosshairs at primary plate intersections.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  2xl: 48px
  plate-margin: 56px
  marginalia-width: 440px
```

- **Desktop Plate (`1440px`):** `56px` outer rails frame a `1328px` active plate. In the Scholar Monograph view, the plate splits asymmetrically into a `1000px` light limestone monograph and a `440px` dark obsidian Atlas AI marginalia pane separated by a single continuous vertical hairline.
- **Mobile Plate (`390px`):** Single-column archival ledger with `20px` side gutters, 2x2 hairline metric crosses, and a sticky bottom command input.
- **White Space Rule:** Let archival pages breathe. A ledger that ends with open limestone margin at the foot is calm and finished, never under-filled.

## Elevation & Depth

Depth is expressed through tonal contrast (`paper` vs. `surface` vs. `obsidian`) and `1px` hairline geometry rather than stacked drop shadows.

- **Resting Content (0dp):** Zero drop shadows on KPI strips, tables, funding bars, patent ledgers, or board lists.
- **Floating Overlays Only:** Subtle translucent gray-alpha shadows (`0 20px 48px rgb(0 0 0 / 0.14)`) are reserved exclusively for floating `⌘K` command palettes, evidence popovers, and mobile presentation sheets.
- **Never Stack Surfaces:** Do not place a bordered card inside a bordered card or apply drop shadows to inline list rows.

## Shapes

Sharp architectural restraint derived from Swiss book plates and Vercel Geist materials.

```yaml
rounded:
  none: 0px
  xs: 4px
  sm: 6px
  md: 10px
  lg: 12px
  full: 9999px
```

- **Plate & Ledger Regions:** `0px` (`{rounded.none}`) framed strictly by `1px` rules.
- **Interactive Controls & Inputs:** `4px` to `6px` (`{rounded.xs}` / `{rounded.sm}`) for buttons, search inputs, keycaps (`⌘K`), and copyable DOI snippets.
- **Floating Modals & Overlays:** `12px` (`{rounded.lg}`) for command dialogs and evidence popovers.
- **Monogram Avatars & Status Dots:** `9999px` (`{rounded.full}`).

## Motion & Micro-interaction

Quiet, instrument-calibrated transitions that confirm state changes without playful bounce or theatrical spring physics.

| Transition | Duration | Delay | Timing Function | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `state-change` | `110ms` | `0ms` | `ease-out` | Row hover `2px` maroon hairline & tab focus |
| `marginalia-enter` | `220ms` | `0ms` | `cubic-bezier(0.2, 0, 0, 1)` | Atlas AI obsidian marginalia panel entry |
| `marginalia-exit` | `150ms` | `0ms` | `cubic-bezier(0.3, 0, 1, 1)` | Dismissing marginalia or `⌘K` palette |

- Hovering a scholar ledger row reveals a `2px` Sonoran Maroon left-edge hairline within `110ms` with zero vertical lift or scale jump.
- Streaming Atlas AI SQL traces and citations fade in cleanly without pulsing skeletons or neon shimmers.

## Voice & Content Strategy

- **Tone of voice:** Scholarly, factual, and verifiable. Write like a research archivist and principal engineer — never like a promotional SaaS landing page. Exclude exclamation marks, hype adjectives ("revolutionary", "supercharged", "unlock"), and conversational AI filler ("Great question!").
- **Capitalization:** Sentence case across all headings, section titles, buttons, and table rows; uppercase `Geist Mono` (`{typography.folio-caps}`) strictly for plate folios (`PLATE 001`), column headers, and short provenance status tags.
- **Terminology:** Always preserve source distinctions: say **Scholar** (not User), **Skysong IP** (distinct from **CV Patent**), **Editorial Board** / **Governance Board** (distinct from **Professional Association**), and label cross-source links precisely as **Confirmed match**, **Possible match**, **Observed conflict**, or **Coverage gap**.
- **Button and action labels:** Use concise verb-object phrases stating the exact outcome (`Open scholar monograph`, `Inspect 883-paper bridge`, `Export public brief`), never generic labels like `Submit`, `Click here`, or `Learn more`.
- **Empty, loading, and error states:** Empty lists state the exact public filter applied and offer a one-click reset (`No public CV patents recorded for this unit — clear unit filter`). Read-only SQL timeouts (`3s`) explain the query scope and suggest narrowing by unit or year.
- **Numbers, dates, and units:** Use tabular numerals everywhere; format source capture dates as `YYYY-MM-DD` (`2026-10-08`, `2026-11-02`, `2026-12-02`) in provenance ledgers; format funding with two decimals for flagship awards (`$40.00M`) and one decimal in summary strips (`$8.38B`, `$167.0M`).

## Components

Every component adheres to the `vercel/components.build` specification — headless accessible primitives wrapped with semantic CSS variables, `data-slot` identifiers, and `data-state` declarative styling hooks — documented in `@ui/components-build-manifest.json` and `@ui/globals.geist.css`.

```yaml
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.neutral}"
    typography: "{typography.ui-heading}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 38px
  button-primary-accent:
    backgroundColor: "{colors.tertiary}"
    textColor: "{colors.on-tertiary}"
    typography: "{typography.ui-heading}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 38px
  button-secondary:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.primary}"
    typography: "{typography.ui-heading}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 38px
  input-command:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.primary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 36px
  ledger-row:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.secondary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.none}"
    padding: "{spacing.md}"
  ledger-metadata:
    backgroundColor: "{colors.neutral}"
    textColor: "{colors.muted}"
    typography: "{typography.data-mono}"
    rounded: "{rounded.none}"
    padding: "{spacing.xs}"
  plate-divider:
    backgroundColor: "{colors.rule}"
    height: 1px
  badge-confirmed:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.confirmed}"
    typography: "{typography.folio-caps}"
    rounded: "{rounded.xs}"
    padding: "{spacing.xs}"
  badge-skysong:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ip-blue}"
    typography: "{typography.folio-caps}"
    rounded: "{rounded.xs}"
    padding: "{spacing.xs}"
  badge-possible:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.possible}"
    typography: "{typography.folio-caps}"
    rounded: "{rounded.xs}"
    padding: "{spacing.xs}"
  marginalia-panel:
    backgroundColor: "{colors.obsidian}"
    textColor: "{colors.obsidian-ink}"
    typography: "{typography.body-md}"
    rounded: "{rounded.none}"
    padding: "{spacing.lg}"
  marginalia-footnote:
    backgroundColor: "{colors.obsidian}"
    textColor: "{colors.obsidian-secondary}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.none}"
    padding: "{spacing.sm}"
  marginalia-divider:
    backgroundColor: "{colors.obsidian-rule}"
    height: 1px
  marginalia-sql-trace:
    backgroundColor: "{colors.obsidian-surface}"
    textColor: "{colors.obsidian-confirmed}"
    typography: "{typography.data-mono}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
  marginalia-ip-tag:
    backgroundColor: "{colors.obsidian-surface}"
    textColor: "{colors.obsidian-ip}"
    typography: "{typography.data-mono}"
    rounded: "{rounded.xs}"
    padding: "{spacing.xs}"
  marginalia-possible-tag:
    backgroundColor: "{colors.obsidian-surface}"
    textColor: "{colors.obsidian-possible}"
    typography: "{typography.folio-caps}"
    rounded: "{rounded.xs}"
    padding: "{spacing.xs}"
  marginalia-cta:
    backgroundColor: "{colors.obsidian-maroon}"
    textColor: "{colors.obsidian}"
    typography: "{typography.ui-heading}"
    rounded: "{rounded.sm}"
    padding: "{spacing.sm}"
    height: 34px
```

- **Scholar Ledger Row (`data-slot="scholar-row"`):** Full-width `1px` bottom-ruled row with monochrome circular monogram, `Newsreader` or `Geist` name, tabular `Geist Mono` funding/patent/h-index columns, and a `6px` provenance dot.
- **Compound Dossier (`<ScholarDossier.Root data-scope="public">`):** Composes `.Header`, `.FundingMix`, `.PatentLedger`, `.SkysongCases`, `.BoardsDirectory`, and `.Publications` without prop explosion.
- **Atlas AI Marginalia (`<AtlasAI.Marginalia data-state="grounded">`):** Docked obsidian pane exposing live read-only `ai_assistant_ro` SQL/pgvector traces alongside numbered footnotes `[1]..[5]` tied to dated public snapshots.

## Do's and Don'ts

- **Don't** wrap every metric, grant, patent, or scholar row inside rounded white cards with drop shadows — that produces generic AI-dashboard clutter.
- **Don't** use purple AI sparkle gradients, glowing buttons, or rainbow category pill walls.
- **Don't** set `Newsreader` in Bold or Black, and don't use italic sub-headlines beneath large display titles.
- **Don't** render Sonoran Maroon on body text, page numerals, or decorative borders — reserve it strictly for the primary action, active corridor data strokes, and key index markers.
- **Don't** conflate Pure grants, CV patents, Skysong IP disclosures, and HTML-recovered editorial/governance boards into one unlabeled list, and never expose Nexus Research Roster or private user emails.
- **Do** treat every page as a printed scientific plate anchored on warm matte limestone (`{colors.neutral}`) and `1px` graphite hairlines (`{colors.rule}`).
- **Do** pair light archival evidence with the dark obsidian Atlas AI marginalia pane (`{colors.obsidian}`) so primary source records and AI synthesis remain unmistakably separated.
- **Do** keep every financial total, patent number, Skysong code, and `YYYY-MM-DD` capture date in tabular `Geist Mono` (`{typography.data-mono}`).
- **Do** pass `npx @google/design.md lint DESIGN.md` with zero errors and verified WCAG AA contrast ratios before modifying tokens.
