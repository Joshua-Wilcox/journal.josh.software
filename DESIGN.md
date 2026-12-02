# DESIGN.md — journal.josh.software

## Aesthetic Direction

Quiet Swiss notebook. Editorial minimalism built on paper-and-ink neutrality, hairline structural rules, intentional typographic scale, and strict restraint over chrome, color, icons, and copy. Every pixel exists to help read or record a journal entry; nothing decorates.

## Color System

Two neutral surfaces, one restrained editorial accent, and one semantic destructive hue. Mood tier colors come exclusively from the user's selected palette and are rendered only as small swatches, chart points, bars, or calendar/pixel markers — never as low-contrast body text.

### Light Mode (Default)

| Role | Token | Hex | Contrast Note |
| --- | --- | --- | --- |
| Canvas | `--bg-canvas` | `#FFFFFF` | Primary page surface |
| Subtle surface | `--bg-subtle` | `#F5F5F5` | Inputs, hover wash, empty pixel cells |
| Hairline border | `--border` | `#E5E5E5` | Structural dividers and subtle frames |
| Strong border | `--border-strong` | `#171717` | Focused inputs, active indicators |
| Primary ink | `--ink` | `#111111` | 18.8:1 on `#FFFFFF` |
| Secondary ink | `--ink-secondary` | `#525252` | 7.7:1 on `#FFFFFF`, 7.0:1 on `#F5F5F5` |
| Muted / placeholder ink | `--ink-muted` | `#666666` | 5.7:1 on `#FFFFFF`, 5.2:1 on `#F5F5F5` |
| Primary action bg | `--btn-primary-bg` | `#111111` | Hover `#2B2B2B` |
| Primary action text | `--btn-primary-fg` | `#FFFFFF` | 18.8:1 on `#111111` |
| Accent | `--accent` | `#1B5E3F` | Editorial pine; 7.9:1 on `#FFFFFF` |
| Accent tint | `--accent-subtle` | `#EDF5F0` | Paired with `#11422C` ink |
| Destructive | `--danger` | `#B91C1C` | 6.5:1 on `#FFFFFF` |
| Destructive tint | `--danger-subtle` | `#FEF2F2` | Paired with `#991B1B` ink |

### Dark Mode

| Role | Token | Hex | Contrast Note |
| --- | --- | --- | --- |
| Canvas | `--bg-canvas` | `#0D0D0D` | Primary page surface |
| Subtle surface | `--bg-subtle` | `#171717` | Inputs, hover wash, empty pixel cells |
| Hairline border | `--border` | `#262626` | Structural dividers |
| Strong border | `--border-strong` | `#EDEDED` | Focused inputs, active indicators |
| Primary ink | `--ink` | `#F2F2F2` | 17.5:1 on `#0D0D0D` |
| Secondary ink | `--ink-secondary` | `#A3A3A3` | 7.5:1 on `#0D0D0D` |
| Muted / placeholder ink | `--ink-muted` | `#8C8C8C` | 5.7:1 on `#0D0D0D`, 5.1:1 on `#171717` |
| Primary action bg | `--btn-primary-bg` | `#F2F2F2` | Hover `#D9D9D9` |
| Primary action text | `--btn-primary-fg` | `#0D0D0D` | 17.5:1 on `#F2F2F2` |
| Accent | `--accent` | `#52B788` | 7.8:1 on `#0D0D0D` |
| Accent tint | `--accent-subtle` | `#12261C` | Paired with `#74C69D` ink |
| Destructive | `--danger` | `#F87171` | 7.5:1 on `#0D0D0D` |
| Destructive tint | `--danger-subtle` | `#2B1212` | Paired with `#FCA5A5` ink |

### High Contrast Mode

Light mode switches to `#FFFFFF` canvas, `#000000` ink, and `2px solid #000000` borders. Dark mode switches to `#000000` canvas, `#FFFFFF` ink, and `2px solid #FFFFFF` borders.

## Typography

Self-hosted IBM Plex superfamily (offline-capable PWA):

- **Display / Page headings (`h1`)**: `'IBM Plex Serif', Georgia, serif` — weight `500`, upright roman (never italic), `-0.015em` tracking.
- **UI & Body (`body`, `h2`, `h3`, controls)**: `'IBM Plex Sans', sans-serif` — weights `400`, `500`, `600`.
- **Metadata, Dates, Numerals & Code**: `'IBM Plex Mono', monospace` — weights `400`, `500`, `tabular-nums`.

### Type Scale

Minimum functional font size across the entire interface is `12px` (`0.75rem`).

| Role | Size | Line Height | Weight | Family |
| --- | --- | --- | --- | --- |
| Page heading (`h1`) | `28px` (`1.75rem`) | `1.2` | `500` | IBM Plex Serif |
| Section heading (`h2`) | `18px` (`1.125rem`) | `1.3` | `600` | IBM Plex Sans |
| Item heading (`h3`) | `15px` (`0.9375rem`) | `1.4` | `600` | IBM Plex Sans |
| Body copy | `15px` (`0.9375rem`) | `1.6` | `400` | IBM Plex Sans |
| UI controls & labels | `14px` (`0.875rem`) | `1.4` | `400` / `500` | IBM Plex Sans |
| Metadata / mono | `12px` (`0.75rem`) | `1.4` | `400` / `500` | IBM Plex Mono |

Readable measure: prose and main reading column capped at `760px` (`~68ch` for body text). Heading levels are strictly sequential (`h1` -> `h2` -> `h3`) with greater vertical space above a heading than below it.

## Spacing Scale

Restricted to `4px`, `8px`, `12px`, `16px`, `24px`, `32px`, `48px`:

- `4px` / `8px`: tightly grouped metadata, inline label/value pairs, compact controls
- `12px` / `16px`: form fields, list row padding, intra-section spacing
- `24px`: modal padding, card/panel breathing room
- `32px` / `48px`: separation between major content sections

## Shape, Borders & Elevation

- `2px`: Year-in-Pixels cells, thin 2px progress tracks
- `4px`: Buttons, inputs, selects, tags, calendar cells, segmented controls
- `6px`: Modal dialogs, dropdowns, media thumbnails
- `9999px`: Circular `8px` mood dots and PIN dots only
- **Elevation**: Flat hairline architecture (`1px solid var(--border)`). Zero drop shadows on page content, zero `backdrop-blur` glassmorphism, zero gradients. Modals sit over a solid neutral scrim (`rgba(0, 0, 0, 0.48)`).

## Layout & Component Rules

- **Asymmetric left-aligned reading column**: Desktop uses a quiet `200px` fixed left rail with text-only navigation (`Entries`, `Stats`, `Calendar`, `Goals`, `More`) and a single `New entry` button. Mobile uses a compact sticky top bar (`Journal` + `New` button) and a flat 5-column text bottom bar. No floating action button.
- **Flat hairline sections**: Separate sections and feed entries with `1px` horizontal rules (`border-t` / `divide-y`) and vertical whitespace rather than stacked card boxes.
- **Restrained icon use**: Zero decorative icons in navigation, brand header, auth screen, settings menu, KPI metrics, entry feed tags, or section titles. Icons are limited to genuine functional controls (close, modal formatting toolbar, directional navigation) and user-assigned activity icon configuration.
- **Minimal copy**: Labels state what things are; no marketing taglines, no instructional fluff, no redundant subtitles explaining obvious controls.
- **Motion**: Instant or crisp `120ms ease-out` color/border transitions only. Honor `@media (prefers-reduced-motion: reduce)`.

## Never Do

- Never use Inter, Roboto, Fraunces, Geist, Plus Jakarta Sans, Space Grotesk, or italic serif display headings.
- Never use gradients (background or text), purple/indigo/violet AI defaults, or beige/cream off-white backgrounds.
- Never nest cards inside cards, or wrap every section in shadowed `rounded-2xl` / `rounded-3xl` boxes.
- Never place an icon tile above a heading, or build three-equal-card feature strips.
- Never use `backdrop-blur` glassmorphism, colored glow shadows, or pulsing status dots.
- Never render functional or body text below `12px`, or text failing WCAG AA 4.5:1 contrast.
- Never render mood names in raw unverified palette hex colors; use primary ink paired with a color dot.
- Never add fluff copy, marketing buzzwords, or em-dash-saturated explanations.
