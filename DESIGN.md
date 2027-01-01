# Design system: Lampada

Character: a quiet reading room. The text is the brightest thing on the page; the tools stay around it.
Tokens are at the top of `styles.css` (`body { … }`). Colors come from the user's Obsidian theme: Lampada never fixes a background or an accent of its own.

## Color
- `--lmp-plane` (theme's secondary background): the only surface for cards, chips and rows.
- `--interactive-accent` / `--text-accent`: only where you are (active section, selected verse, progress), the one primary action of a screen, and links. Never on decorative icons or card borders.
- `--lmp-tint` (14% of the accent): a chosen filter or chip, with normal text on it, so it is readable with any accent.
- `--text-muted` for secondary text. `--text-faint` is not enough contrast for words: only for arrows and separators.
- `--lmp-night` with the `--lmp-lamp` glow: only the daily text in the home, the one strong surface of the app. Same in light and dark themes, with its own text colors.
- `--lmp-lamp` (amber): reading programs, in the home.
- Color says what a thing is. Cards take 11–13% of the color of their group (`--lmp-cat`) over the page; the full color only on small marks with white on top (a small book, a row icon).
- Library: a category is a shelf in its full color (84%, the rest black), white text, its covers showing from the bottom; the page of a publication opens with a panel in the same color, and the numbers of its list take it too. Every category has a color: a new one needs its `.cat-lib-<id>`.
- Bible books: tiles filled with the color of their group (84%, the rest black), white text.
- Bible groups (`--lmp-cat-*`) and highlights (`--lmp-hl-*`) carry meaning: do not reuse them as decoration.

## Typography
- `--lmp-serif` (Literata, already in the plugin for reading): titles, references, the daily text. It says "book"; the contrast with the interface font replaces bold and capitals.
- Interface font: everything you press or scan.
- Scale: 11 / 12 / 13 / 15 / 17 / 19 / 22 / 28 / 36. Page title 36 (30 on the phone), weight 500; section title 19, weight 600; small text at least 11.
- No uppercase labels with wide spacing: section titles are in sentence case.

## Space
- 8–12 inside a group, `--lmp-gap-section` (36) between groups: the empty space separates, not a box.

## Shape
- 16 for the Library shelves, 20 for the panel of a publication: large surfaces in full color.
- `--lmp-radius` (12) cards, `--lmp-radius-s` (8) tiles and covers, full round for chips.
- Separation: flat planes. No border plus fill plus shadow on the same element; a hairline (`--lmp-line`) only between rows of the same card and under bars. Shadows only on what floats (popups, sheets).

## Components
- Main button: accent, one for each screen. The others: plane, no shadow. Touch targets 44px on the phone.
- A section that is mostly text (daily text, reading program) has no card around it.
