# Cores

A static Astro site that collects color palettes extracted from a folder of reference images, deployed to GitHub Pages.

**Live site: [willyanfx.github.io/Cores](https://willyanfx.github.io/Cores/)**, with the [brand lab](https://willyanfx.github.io/Cores/brand/), the [brand studio](https://willyanfx.github.io/Cores/studio/) and the [color of the day](https://willyanfx.github.io/Cores/today/).

## How it works

1. **Extract.** Images in `palettes_base/` (palette cards) and `reference/` (brand moodboards) were read one by one. Printed hex codes were transcribed and checked against the pixels. Where no code was printed, colors were sampled with `scripts/colors.py`. Each batch lands in `data/extracted/batchN.json`.
2. **Merge.** `npm run palettes` combines the batches into `src/data/palettes.json`, dropping duplicates and anything with fewer than two valid colors.
3. **Build.** `src/content.config.ts` loads that file as the `palettes` content collection. The home page lists every palette with hue, mood and search filters. Each palette gets a page at `/p/<id>/` with color values, a contrast table, an in-use preview and CSS, Tailwind or JSON exports. The colors show as Stripes (wrapped into balanced rows when there are too many to label in one), a Square card, or Scales: one tall card per color with a 50–950 tonal scale in OKLCH (`tonalScale` in `src/lib/color.ts`), in four styles that share the same numbers (data in `src/lib/scales.ts`, cards in `src/components/ScaleCards.astro`). Gradient runs the scale down the card above a panel of values, swatches and contrast chips. Spec sheet fills the card with the color and lists base values, two text-contrast checks, its use and best pairing, then every step with its hex. Type sets a specimen in the card's ink with a type-size ramp across the steps. Soft uses step 100 and gives each card one of eight motion approaches in turn (spring, linear, ease in, ease out, ease in-out, overshoot, gravity bounce, stagger, defined in `src/lib/motion.ts`). The card plays it live in its own color, lists the settings with a copyable CSS easing, and labels five steps with where that motion fits. Demos run only while on screen and stay still under reduced motion. The chosen style is remembered per browser, and a Scales export gives every step as a CSS variable. A fourth view, Gradient, shows the palette the way gradient-palette cards do: one tall blend of its lead gradient (the source's own stops when the image printed them, else the longest gradient built from the palette), with each stop as a flat chip down the side labelled with its position, hex and OKLCH lightness, chroma and hue. Click a chip to copy its hex or the blend to copy its CSS. The chosen view is remembered per browser. Below the views, a Gradient table blends every pair of colors once (row into column, lightest at the top left, up to eight colors spread by lightness, from `pairTable` in `src/lib/palettes.ts`). Pairs that sit next to each other in one of the source's own gradients carry a dot, and each cell copies its CSS. Single-hue ramps (tagged `scale`) skip it.
4. **Color of the day.** `/today/` shows one named color per day as a card with its HEX, RGB, HSL and OKLCH values, plus a 1080 × 1080 PNG download. The pick is made in the browser for the visitor's local date, by walking a fixed shuffle of every named color in the collection (`getDailyColors` in `src/lib/palettes.ts`). No color repeats until the whole list has been used. `?d=YYYY-MM-DD` shows a past day.

The source images are git-ignored. Only the extracted colors are published.

## App shell and the working palette

Every page renders inside `src/layouts/App.astro`: a sidebar with the nav (Explore, Brand, Reference), a collapse button that shrinks it to an icon rail, and the **working palette**. Pin a palette with the round button on a library card or "Use as working palette" on its page. It then shows in the sidebar, tints the sidebar mark, and opens in the brand lab and studio through `?p=<id>`. Stepping through palettes in the studio, or picking a starter in the brand lab, updates it too. So does editing colors in either tool: the working palette becomes "<name>, edited" and the other tool opens on the edited colors (the lab maps them to its six roles with `labColors()` from `src/lib/roles.ts`). Generate in the lab makes "Brand lab colors", with no library palette behind it. The state is one localStorage key, `cores-palette`, managed by `src/lib/working.ts`. On phones the sidebar becomes a bar across the top.

## Logo

The mark is nested chevron bands on an iOS-style squircle with the outlined "Cores" wordmark, defined in `src/lib/logo.ts`. `logoRamp()` turns any palette into a dark-to-light ramp, one color per band. On the home page `src/components/Logo.astro` starts in monochrome and then moves through every palette in the collection, linking to the one on show. `src/pages/logo.svg.ts` builds a standalone `/logo.svg` that animates through eight palettes on its own, for use outside the site.

## Brand studio

`/studio/` tries a brand on every palette. (The six-color brand lab lives separately at `/brand/`. A logo uploaded there goes through the same `readArt()` as the studio (`src/lib/art.ts`): it is trimmed and its background knocked out, shown in one brand color or its original colors, and a wordmark (wider than 1.6:1) stands in for the brand name. The construction tile draws a clear-space diagram from the logo's measured bounds, or the geometry behind a built-in mark. Every change there can be undone with Undo or ⌘Z and redone with ⇧⌘Z, and the last twelve palettes it showed stay in a Recent palettes row, kept in localStorage as `cores-brand-recent`.) Upload a symbol and a wide logo (SVG or PNG; an opaque image has its background knocked out), or tick "No symbol, use the logo" to have the logo stand in wherever the symbol would go. Set a name and tagline, then step through palettes with the arrows, the filmstrip, Shuffle or Play. The board below is a deck of nine slides printed on the palette's own paper: a cover, the logo on every palette color, symbol and logo sheets, the color system with tints, typography, posters, a full-color in-app slide with two phone screens, and applications. Each palette color is a registered CSS `<color>` property, so blocks fade between palettes in a ripple. The cover is a banner of stepped color bands under the tagline. The Type panel takes a pairing preset or any Google Fonts family (or your own .woff2, .woff, .ttf or .otf) for headings and body, with sliders for heading weight, tracking and corner radius. Swatches can be edited, and Swap lead moves the primary role to the next color. Roles and inks come from `src/lib/brand.ts`. Uploads and settings stay in the browser's localStorage, and `?p=<id>` opens a given palette.

## Design system

`/system/` documents the site's own design system: the logo and how it takes on a palette, the five interface color tokens with their light and dark values, hue families and color roles, the type scale, layout and radius, motion curves, the palette card and logo rendered live beside specimens of the controls, contrast checks, do and don't pairs, and the full token block. Token values are read from `src/styles/global.css` at build time, so the page stays in step with the CSS. A numbered contents rail on the left tracks the section in view. A **Customize** panel (`src/components/SystemPlay.astro`) lets you try the page in any palette: pick one by name, step through or shuffle, or click a sample mark in the Logo section. The five tokens are derived from the palette (`themeFrom` in `src/lib/theme.ts`, which keeps ink at 7:1 and muted at 4.5:1 or better) and each can be edited, along with an accent. You can force light or dark, choose a type pairing or any Google Fonts family, set the heading weight, base size and scale, and rename the system, recolor the logo or upload your own mark. The page's printed values (token hexes, roles, contrast, the token block) follow along, `?p=<id>` opens a palette, and the choices are kept in this browser until Reset all.

## Generate

`/create/` makes new palettes four ways, all from `src/lib/generate.ts` (pure functions, shared by the page and the build):

- **Harmony** turns a hue rule (mono, analogous, complementary, split, triad, square, compound) around a base color in OKLCH, so the colors share a lightness and only the hue moves. Extra colors step lighter and darker. "Even chroma" caps every color at the chroma all its hues can hold in sRGB (`maxChroma` in `src/lib/color.ts`), so the other colors match in strength; the Chroma readout shows the capped value when it is lower. The base is kept exactly as given, so it can stay more saturated than the rest.
- **Scale** stretches one color into a ramp with lighter and darker steps, letting hue and chroma drift toward each end (warm highlights, cool shadows). Eleven steps are named 50–950. It is separate from `tonalScale`, which the palette pages use unchanged.
- **Path** joins two to five anchors with curves through OKLCH. Lightness, chroma and hue each take their own easing, with a mid-segment lift and chroma boost, the long way round the wheel, a closed loop and a global hue turn.
- **Cosine** shapes each RGB channel as `a + b·cos(2π(c·t + d))` and samples the middle of each slice, with seven starting presets.

Click a color to copy it. Lock the ones to keep, and Reroll (or Space) randomizes the method's settings around them. A hue wheel and a lightness chart show where the colors sit. **Try it on** puts the palette on buttons (with hover, pressed and disabled states), a field, a switch, chips, an alert, a chart and a progress bar, in light and dark (`bench` in `src/lib/bench.ts`, markup in `src/components/UiBench.astro`), and lists six contrast checks as the palette gives them, with nothing adjusted to pass. Exports are CSS variables, a Tailwind v4 `@theme` block, or design tokens JSON. "Use as working palette" sends the colors to the sidebar, the brand lab, the studio and the effects page, and "From working palette" starts a method from the colors already there. The URL's `?g=` holds the method, its settings and the locks, so a link reopens the same palette. Anything in it is checked and clamped by `sanitize` first. The last state is kept per browser as `cores-create`.

## Effects

`/effects/` runs fourteen image shaders on the working palette: dither, ASCII, halftone, line screen, riso, scanlines, glass, materials, pixel sort, posterize and film grain, plus three plain ones meant for stacking (gradient map, blur and adjust). The source is a palette landscape that loops every eight seconds, the Cores mark, or an image or video you upload. Each effect prints in inks chosen from the palette (`inksFrom` in `src/lib/effects.ts`): a dark-to-light ramp of up to eight colors, a paper color, and two riso inks far apart in hue. Glass, materials, pixel sort, blur and adjust keep the colors they are given. Materials lays a pane over the image in one of ten CSS materials (clear, frosted, liquid, satin, smoked, amber, pearl, obsidian, chrome, aluminium), after recipes by @volkanakielle.

Effects stack as **layers**, up to six, run top to bottom: the first reads the source and each later one reads the result so far. Every layer has its own sliders, a blend mode (normal, multiply, screen, overlay, soft light, difference, lighten, darken), a mix and an eye to hide it. Add a layer with Add, reorder by dragging or with the arrows, and undo or redo any change with the buttons, ⌘Z and ⇧⌘Z (a slider drag is one step). ← and → swap the selected layer's effect, and an effect card puts that effect on the selected layer. **Styles** are named stacks to start from (Newsprint, Riso zine, Terminal, Banknote, Dream glass, Arcade, Melt, Bloom); the header shows a style's name until you change it. Copy GLSL copies the selected layer's shader, Copy link copies the page URL, and Save PNG renders the whole stack at 1080 × 1350.

The URL's `?s=` holds the stack (effect, values, mix, blend and visibility per layer, as base64url JSON), so a link reopens the same stack; `?style=<id>` opens a style and `?fx=<id>` a single effect. Anything decoded goes through `sanitizeStack` first, which drops unknown effects and clamps every number. `?p=<id>` or Shuffle tries a library palette on this page only, without changing the working palette. The stack is kept per browser as `cores-effects`. The shaders and their parameters are plain data in `src/lib/effects.ts`; layers, styles and the URL token are in `src/lib/stack.ts`. `src/lib/fx-render.ts` draws every view from one shared WebGL context: each layer renders into a texture that the next reads, blending happens in its own pass, and the last pass is copied onto that view's canvas. Views run only while on screen, and the page holds still under reduced motion.

## Commands

| Command             | What it does                                 |
| ------------------- | -------------------------------------------- |
| `npm install`       | Install dependencies                         |
| `npm run palettes`  | Rebuild `src/data/palettes.json` from batches |
| `npm run dev`       | Dev server at http://localhost:4321          |
| `npm run build`     | Build the static site into `dist/`           |

Color helpers for sampling images (requires Pillow):

```bash
python3 scripts/colors.py dominant palettes_base/<file> 8
python3 scripts/colors.py sample palettes_base/<file> <x> <y>
```

## Deploying to GitHub Pages

1. Push this folder to a GitHub repository with `main` as the default branch.
2. In the repo, open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Each push to `main` runs `.github/workflows/deploy.yml`. The site is published at `https://<owner>.github.io/<repo>/`.

`astro.config.mjs` reads `GITHUB_REPOSITORY` during the Action to set `site` and `base`, so no manual config is needed. A repo named `<owner>.github.io` is served from the root.
