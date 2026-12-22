# Design system

How a screen in 4PL OS should look, in one page. The values live in `src/index.css` (colour, shape, depth) and
`tailwind.config.js` (the names); shared parts live in `src/ui/bits.tsx`. Use the names below, not raw values.
Chart colours and rules are in `docs/ARCHITECTURE.md`.

## Type

Six steps, size and line height together. Weight carries emphasis: 400 for text, 500 for controls and table heads,
600 for headings and figures.

| Class | Size | For |
|---|---|---|
| `text-label` | 11 px | chips, badges, keys |
| `text-small` | 12 px | captions, notes, table heads |
| `text-body` | 13 px | text, tables, controls |
| `text-section` | 15 px | a section's heading |
| `text-page` | 20 px | the page's one headline |
| `text-figure` | 24 px | a headline figure |

Form fields on a phone stay at `text-[16px] sm:text-body`: below 16 px iOS zooms the page when a field is tapped.

Older screens use sizes in between (`text-[12.5px]`) and four corner radii (`rounded-[4px]`). `index.css` resolves those
to the nearest step, so they already follow the scale. Replace them with the names when you change a screen, not in bulk:
a repo-wide replacement conflicts with every open pull request.

## Colour

- **Surfaces**, back to front: `bg-bg` (the page), `bg-panel` (bars and side panels), `bg-raise` (cards, fields, menus).
- **Text**: `text-ink`; `text-muted` for secondary; `text-faint` for the least important. All read at 4.5:1 or better on
  every surface (`tests/logic/colourtokentest.ts`).
- **Lines**: `border-line` around things, `border-line2` between rows.
- **Status**: `red`, `amber` and `ok` mean something is wrong, needs care or is fine. Never decoration. `ai` marks what
  Claude does, links and focus.
- A colour never carries the meaning alone: a word or a sign goes with it.
- An opacity works on every token (`bg-ink/70`): `tailwind.config.js` mixes it with transparent.
- A new colour or shadow is declared with `light-dark()` in the `:root, .scheme-dark` block, or the globe breaks.

## Shape, depth and space

- `rounded-control` (6 px) for controls, `rounded-card` (8 px) for cards and menus, `rounded-label` (4 px) for chips.
- `shadow-rest` for a control or card at rest, `shadow-float` for what floats: menus, dialogs, drawers.
- Space in steps of 4 px. A page's content starts 20 px from its edge (`px-5`), so headings, figures and tables line up.

## Parts

- `PageHead` opens a page: its headline, a line under it and its actions. `SectionHead` for a section. `Chevron` for what folds and for what opens a menu, never a typed arrow.
- `Intro` says what a screen is for: a line or two, the rest behind "How it works". Estimates, assumptions and sandbox notes stay in view.
- Tabs of an app: `TabRow` for eight views or fewer, `TabNav` (grouped, down the side) for more. Both are one drop-down on a phone.
- `JumpList` for a page several windows long: a list of its sections that marks the one in view.
- `Btn`: one `solid` button per view, for the main action; `line` for the others; `ghost` in rows; `ai` when Claude does it.
- `Stat` in a `.stat-row` for headline figures. `Status` and `Sev` for a shipment's status and an exception's severity.
- `rowOpen` on a table row that opens something: `<tr {...rowOpen(() => …)}>` works by mouse, Enter and Space. A field always has a label or an `aria-label`; a placeholder is not a name.
- `Empty` when there is nothing to show: say what belongs here and how to get it, with the button that does it.
- `TabNav` for an app with many views: a grouped list down the side from 1280 px, a row below that, one drop-down on a phone. Add a new tab to its group in `TAB_GROUPS` (`ui/paths.tsx`).

## Every screen

- Puts what to do now above what explains it.
- Opens with its answer: a headline that says what is going on, then the figures, then the detail.
- Keeps explanations short, or behind the "?". Labels for simulated data and stated assumptions always stay visible.
- Numbers are right-aligned with `tnum` and carry their unit.
- Fits from 1440 to 390 px (`tests/browser/fit.spec.ts`) and works in light and dark.
