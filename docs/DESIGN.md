# Design system

How a screen in 4PL OS should look, in one page. The values live in `src/index.css` (colour, shape, depth) and
`tailwind.config.js` (the names); shared parts live in `src/ui/bits.tsx`. Use the names below, not raw values.
Chart colours and rules are in `docs/ARCHITECTURE.md`.

## Type

Seven steps, size and line height together. Weight carries emphasis: 400 for text, 500 for controls and table heads,
600 for headings and figures.

| Class | Size | For |
|---|---|---|
| `text-label` | 11 px | chips, badges, keys |
| `text-small` | 12 px | captions, notes, table heads |
| `text-body` | 13 px | text, tables, controls |
| `text-section` | 15 px | a section's heading |
| `text-page` | 20 px | the page's one headline |
| `text-figure` | 24 px | a headline figure |
| `text-display` | 32 px | the welcome's headline, nowhere else |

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
- Text on a filled `red` or `ai` badge is `text-bg`, never white: the fills turn light in dark mode.
- A colour never carries the meaning alone: a word or a sign goes with it.
- An opacity works on every token (`bg-ink/70`): `tailwind.config.js` mixes it with transparent.
- A new colour or shadow is declared with `light-dark()` in the `:root, .scheme-dark` block, or the globe breaks.

## Looks

A person can choose another look (#1506, `src/ui/look.ts`): The Waterline, Engraved Ledger, Long Shadow or The Mix. Each is a
stylesheet in `src/ui/looks` that sets the tokens again, in light and dark, with its own typeface, corners, depth and motion.
A screen is built once, to this page, and works in all five.

- Use the tokens and the named sizes. A raw colour or a font named in a screen stays as it is in every look, and shows.
- A new `light-dark()` token in `src/index.css` gets a value in each look. `tests/logic/looktest.ts` checks that, the contrast,
  the chart colours with colour-blind vision, and that red, amber and green keep their meaning.
- A look's rules sit inside `@media screen`, so print and PDF always use Current.
- Display faces are for headings and figures of 18 px and more. Tables, controls and notes use the look's text face.

## Shape, depth and space

- `rounded-control` (6 px) for controls, `rounded-card` (8 px) for cards and menus, `rounded-label` (4 px) for chips.
- `shadow-rest` for a control or card at rest, `shadow-lift` for a card under the pointer, `shadow-float` for what floats: menus, dialogs, drawers.
- Space in steps of 4 px. A page's content starts 20 px from its edge (`px-5`), so headings, figures and tables line up.

## Motion

Motion says where something came from or what changed. It is short, it happens once, and it never holds anybody up:
what arrives can be clicked from its first frame, and nothing plays on the way out.

| Token | Tailwind | For |
|---|---|---|
| `--t-quick` 120 ms | `duration-quick` | hover, press, focus, a backdrop |
| `--t-base` 180 ms | `duration-base` | a screen, menu, dialog or drawer arriving; a mark that moves |
| `--t-slow` 320 ms | `duration-slow` | a figure counting to its new value; a chart moving to new data |
| `--ease-enter` | `ease-enter` | what arrives: fast, then settles |
| `--ease-move` | `ease-move` | what goes from one place to another |

- `animate-fade`, `animate-rise` and `animate-pop` bring in something new. `animate-draw` draws an SVG line that has
  `pathLength={1}` and `strokeDasharray="1"`, once.
- Dialogs, menus and controls get theirs without a class: `role="dialog"` with `useDialog` grows from the control that
  opened it, `role="menu"` hangs from its button, and every button answers a press.
- `animate-grow` draws a straight rule out from its start; the welcome uses it once.
- `Waiting` is the one sign for a wait, with words. For a whole screen, `Loading` takes the `shape` of what is coming
  (`list`, `figures`, `cards`, `map`) and draws its outline around it after 150 ms.
- `Figure` counts to a new value when the data changes, never when a screen opens. `Stat` uses it already.
- `shadow-lift` is for a card under the pointer; it goes back to `shadow-rest`.
- With reduced motion set, `index.css` turns every CSS animation and transition off, so an element's resting style must be
  its finished state. Motion made in script asks `still()` (`ui/bits.tsx`) first.
- Not the View Transitions API for changing screens: Chromium drops clicks while one runs, measured in #1073.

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
