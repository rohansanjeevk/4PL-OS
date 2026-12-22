## One design system for every screen (#826, part 1)

- **Type**: six sizes instead of nineteen, each with its line height. Older half-pixel sizes resolve to the nearest step in `index.css`, so every screen follows the scale now.
- **Surfaces**: a clearer step between page, panel and card in light and dark; controls and cards have a consistent corner and a slight shadow.
- **Contrast**: the lightest grey text was about 3:1 in light mode and under 4:1 in dark; it now reads at 4.5:1 or better, held by a test.
- **Parts**: drop-downs drawn the same everywhere, a dot beside each shipment status, figures lined up with the headings, and empty screens centred with an icon.
- `docs/DESIGN.md` sets out the scale, colours, shapes, parts and what every screen does.
