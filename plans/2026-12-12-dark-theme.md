# Optional Dark Theme Implementation Plan

> Superseded 2026-12-17: the switch and the theme were removed, and dark is left
> to Safari's Adaptive Dark Mode.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An opt-in dark theme, switched from a sun/moon toggle in the footer, remembered per device, light by default.

**Architecture:** `html[data-theme="dark"]` swaps the two theme tokens (`--ink-rgb` and `--white`), which inverts everything painted from them, hero and footer included. What must not invert gets its own treatment: shadows and the non-hero photo scrims move to a fixed dark channel, a few whites that must stay white move to a fixed white, and the menu overlay and dark photo browser are "islands" that put the light-theme token values back on a lifted dark. Card and box frames read a `--frame` token so dark can soften them. A classic inline script in `<head>` applies the stored choice before first paint.

**Learned from the browser peek (branch `spike/dark-peek`, throwaway):** tokens derived from `--ink-rgb`/`--white` (`--ink`, `--paper`, `--button-bg`, `--button-text`) resolve where they are declared, so an island must re-declare them or it keeps the root's values. `.footer svg` (the KP mark's sizing) also hits any svg in the footer; the toggle's icons need a more specific rule.

**Tech Stack:** Astro 7, plain CSS custom properties, vanilla JS, `scripts/check.mjs` (headless Brave over DevTools).

**Spec:** `plans/2026-12-12-dark-theme-design.md`

## Global Constraints

- Default is always light. No `prefers-color-scheme` handling (decided 2026-12-12).
- The light theme must render exactly as it does today, pixel for pixel.
- No image, poster or portrait gets a filter in either theme.
- Nothing dark is pure black: the dark ground is the existing ink `#1E1B14`.
- Dark values (settled in the peek): ground `#1E1B14`; text `rgb(236 234 228)`; hero and footer invert to light; menu and dark photo browser islands on `#2E2A22`; frames `#8F897E` at 2px (buttons and focus rings unchanged); root past the footer `rgb(236 234 228)`; masthead `rgb(30 27 20 / 0.90)`; theme-color `#1E1B14`.
- Storage: `localStorage` key `parchant-theme`, value `dark` or absent. Every access in `try/catch` (Safari private mode throws).
- Toggle label: Czech, `aria-label="Tmavý režim"`.
- Contrast: WCAG 4.5:1 body text, 3:1 large text, at 320px and 390px, in both themes.
- Code comments in English, in the file's existing voice (why, not what).
- Work on branch `dark-theme`; commit per task; do not push or merge without the user's go-ahead.

## Review Focus

1. **The menu opened in dark mode.** It must look exactly as in light mode: dark overlay, white words. Test in Task 2 (contrast with the menu open, dark, and overlay colour still dark).
2. **The ticket card hover in dark.** Hover swaps `--ticket-*` to ink/white, so in dark it turns light with dark text, and the red Vstupenky chip must keep its white ring. Test in Task 2 (chip ring stays `rgb(255, 255, 255)` in dark).
3. **The /fotky/ and /soubor/ photo browser in dark.** Its tint is hard-coded `255 255 255`; the bar and arrows over it must still read. Test in Task 2 (contrast with the browser open, dark).
4. **Storage blocked.** With `localStorage` throwing, the page must load light and the toggle must still switch the current page. Test in Task 3.
5. **Overscroll past the footer on iOS.** The root colour must equal the light footer in dark, or a dark strip shows past the end. Test in Task 2 (dark variant of "the ground past the end of the page").

---

### Task 1: Fixed tokens for what never inverts

Pure refactor; the light theme does not change.

**Files:**
- Modify: `src/styles/global.css` (`:root`, every `box-shadow`, `.ticket__bubble--tickets`)
- Modify: `src/styles/card-flip.css:33`
- Modify: `src/pages/index.astro` (scrims at ~433-436, ~634-637, ~664-665; shadows ~894)
- Modify: `src/components/PhotoBrowser.astro` (~388-389, ~392)

**Interfaces:**
- Produces: `--always-dark-rgb: 30 27 20` (shadows, scrims over photos) and `--always-white: #FFFFFF` (the red chip's ring and text, the photo browser's segment marks over photos). Neither is ever overridden by a theme.

- [ ] **Step 1: Baseline screenshots, light**

Run `npm run build && npm run preview` (background), then with `PORT` set to the port it prints:
`for p in / /program/ /soubor/ /fotky/ /repertoar/ /o-nas/; do node scripts/shot.mjs "http://localhost:$PORT$p" "$TMPDIR/before$(echo $p | tr / _).png"; done`
Expected: six PNGs.

- [ ] **Step 2: Add the two tokens to `:root` and move uses onto them**

Every `rgb(var(--ink-rgb) / x)` inside a `box-shadow` becomes `rgb(var(--always-dark-rgb) / x)`. Leave as `--ink-rgb`: the hero's scrims in `index.astro` (~433-436, ~634-637, ~664-665; they invert with the hero), the nav overlay (`global.css` ~714) and the muted text in `program.astro:184`. Also add `--frame: var(--ink)` and `--frame-width: 3px` to `:root`, and change every card/box border written `3px solid|dashed var(--ink|--accent|--ticket-frame)` to `var(--frame-width) solid|dashed var(--frame)` - not `.button` borders, not outlines. The peek's diff (`git diff main spike/dark-peek`) lists the 19 places. `.ticket__bubble--tickets` ring and text, and `.browser__segments button[aria-current]::before`, take `--always-white`.

- [ ] **Step 3: Verify nothing moved**

Run: `npm run check` → `0 check(s) failed` (same count of passes as before).
Re-shoot the six pages to `after*.png` and compare: `for f in $TMPDIR/before*.png; do cmp "$f" "${f/before/after}" || echo "DIFF $f"; done` → no output. A diff from the hero's rotating photo is acceptable only on `/`; re-shoot once to confirm.

- [ ] **Step 4: Commit**

```bash
git checkout -b dark-theme
git add src/styles src/pages/index.astro src/components/PhotoBrowser.astro
git commit -m "Give shadows and photo scrims a dark that never inverts"
```

### Task 2: Dark tokens, islands, and no flash on load

**Files:**
- Modify: `scripts/lib/browser.mjs:110` (`visit` options)
- Modify: `scripts/check.mjs` (new dark pass after the width loop)
- Modify: `src/styles/global.css` (`:root` comment at ~72, dark block, `html` root background, PhotoBrowser tint token)
- Modify: `src/layouts/Base.astro` (`<head>` script, theme-color comment)
- Modify: `src/components/PhotoBrowser.astro:163`
- Modify: `README.md:73-74`

**Interfaces:**
- Produces: `visit(url, { ..., theme: 'dark' })`. Before navigating, it registers `Page.addScriptToEvaluateOnNewDocument` with `localStorage.setItem('parchant-theme','dark')` plus a first-frame probe (`requestAnimationFrame(() => window.__firstFrameTheme = document.documentElement.dataset.theme ?? null)`), and removes it after the visit with `Page.removeScriptToEvaluateOnNewDocument`.
- Produces: `html[data-theme="dark"]` is the only switch; Task 3 sets and clears it.
- Produces: `applyThemeColor()` is not needed here: the head script writes the meta content directly.

- [ ] **Step 1: Write the failing checks** in `check.mjs`, as a `DARK_CHECKS` list run for every route at 320 and 390 with `theme: 'dark'`:

- `dark: theme applied before first paint`: `window.__firstFrameTheme === 'dark'`, and the theme script is the first `<script>` in `<head>`, has no `src`, and no `type="module"`.
- `dark: text meets WCAG contrast` - reuse the light contrast expression unchanged (lift it into a const shared by both).
- `dark: the ground past the end of the page is the footer`: WebKit blend of html/body equals `rgb(236, 234, 228)`; `main` and `.masthead-space` are `rgb(30, 27, 20)`; footer background `rgb(236, 234, 228)`; no seams.
- On `/`, `dark: the hero and footer invert, frames soften`: `.hero` background `rgb(236, 234, 228)`, `.production-card` border `2px` `rgb(143, 137, 126)`.
- `dark: no image carries a filter`: every `img` has computed `filter === 'none'`.
- `dark: color-scheme and theme-color follow`: `getComputedStyle(html).colorScheme === 'dark'` and `meta[name=theme-color]` content `#1E1B14`.
- On `/` only, `dark: the Vstupenky chip keeps its white ring`: first box-shadow colour on `.ticket__bubble--tickets` is `rgb(255, 255, 255)` (skip with `nothingToPlayOr` when no dates).
- On `/` only, `dark: the menu is unchanged`: click `.burger`, wait 400ms; `.nav` background is `rgb(46 42 34 / 0.94)`-ish (red channel below 60), and the contrast expression scoped to `.nav` finds no problems.
- On `/soubor/`, `dark: the photo browser reads`: open the first portrait, wait 600ms, contrast expression scoped to `.browser`, expect no problems.

- [ ] **Step 2: Run to see them fail**

Run: `npm run check` → the dark checks FAIL (first-frame theme `null`, ground white). Light checks still pass.

- [ ] **Step 3: Head script in `Base.astro`**

A `<script is:inline>` placed directly after `<meta name="theme-color">` (so the meta already exists) and before any stylesheet: in `try`, if `localStorage.getItem('parchant-theme') === 'dark'`, set `document.documentElement.dataset.theme = 'dark'` and the theme-color meta's content to `#1E1B14`. Update the theme-color comment to say it follows the theme.

- [ ] **Step 4: Dark block in `global.css`**

```css
html[data-theme="dark"] {
  color-scheme: dark;
  --ink-rgb: 236 234 228;
  --white: #1E1B14;
  --ground-deep: #2E2A22;
  --masthead-bg: rgb(30 27 20 / 0.90);
  --frame: #8F897E;
  --frame-width: 2px;
  background-color: rgb(236 234 228); /* the root past the footer matches it */
}
/* Islands: the menu keeps its light-theme reading, on a lifted dark. Derived
   tokens resolve where declared, so they are declared again here. */
html[data-theme="dark"] :is(.nav, .browser[data-kind='photos']) {
  --ink-rgb: 46 42 34;
  --white: #FFFFFF;
  --ink: rgb(var(--ink-rgb));
  --paper: var(--white);
  --button-bg: var(--ink);
  --button-text: var(--white);
}
html[data-theme="dark"] .browser[data-kind='photos'] { --ink-rgb: 30 27 20; }
```

`color-scheme: only light` on `:root` stays for light. `PhotoBrowser.astro:163` `--ground-rgb: 255 255 255` becomes a token that is `255 255 255` in light and `30 27 20` in dark. Rewrite the "Deliberately single-theme" paragraph in `global.css` and `README.md` to: light is the default and the client's approved site; dark is an opt-in from the footer, added 2026-12-12 on the developer's initiative.

- [ ] **Step 5: Run and fix until green**

Run: `npm run check` → `0 check(s) failed`. Where the contrast check names an element, decide whether it belongs to an island or needs `--always-*`; do not lower a ratio.

- [ ] **Step 6: Commit**

```bash
git add scripts src README.md
git commit -m "Add a dark theme behind data-theme, applied before first paint"
```

### Task 3: The footer toggle

**Files:**
- Modify: `src/layouts/Base.astro` (footer markup, toggle script)
- Modify: `src/styles/global.css` (`.theme-toggle` styles, near `.footer__address`)
- Modify: `scripts/check.mjs`

**Interfaces:**
- Consumes: `html[data-theme="dark"]`, key `parchant-theme`, `visit({ theme: 'dark' })` from Task 2.
- Produces: `<button class="theme-toggle" role="switch" aria-checked="false|true" aria-label="Tmavý režim">` in `.footer .page__inner`, after `.footer__links`, with two inline SVG icons (sun, moon) in `currentColor`, `aria-hidden="true"`.

- [ ] **Step 1: Write the failing checks**

- Generic, every route, light: `the footer has the theme switch`: exactly one `.footer .theme-toggle`, it is a `BUTTON`, `role` is `switch`, `aria-checked` is `"false"`, `aria-label` is `Tmavý režim`, height at least 44px.
- On `/`, light: `the switch turns the page dark and remembers it`: click it; expect `html.dataset.theme === 'dark'`, `aria-checked === 'true'`, `localStorage.getItem('parchant-theme') === 'dark'`, theme-color `#1E1B14`. Click again; expect no `data-theme`, `aria-checked "false"`, storage key absent, theme-color `#FFFFFF`.
- On `/`, `theme: 'dark'`: switch shows `aria-checked "true"` on load.
- On `/`, storage blocked (init script replaces `localStorage` getters with ones that throw): page loads light with no console error, and clicking still sets `data-theme="dark"`.
- Reduced motion (`reducedMotion: true`): wrap `document.startViewTransition` with a counter, click; expect the counter to stay 0 and the theme to change.

- [ ] **Step 2: Run to see them fail**

Run: `npm run check` → the five new checks FAIL (no `.theme-toggle`).

- [ ] **Step 3: Implement `setTheme(theme: 'light' | 'dark'): void` in the `Base.astro` footer script**

Sets or removes `data-theme`, `aria-checked`, the theme-color meta, and storage (in `try`). The click handler calls it through `document.startViewTransition(() => setTheme(next))` when that exists and `matchMedia('(prefers-reduced-motion: reduce)')` does not match; otherwise calls it directly. The cross-fade uses the site's existing root view-transition duration. On load, `aria-checked` is read from `data-theme`.

- [ ] **Step 4: Style it**

Take the peek's toggle as drawn (64x32 track, 24px knob, `currentColor` = `--white`, the icon under the knob in `--ink`), so it is light-on-dark in light mode and dark-on-light in dark. Its svg rule must be `.footer .theme-toggle svg` with `margin: 0; display: block`, or the KP mark's `.footer svg` sizing takes it. Knob slide `transition: transform 180ms ease` inside `prefers-reduced-motion: no-preference`. Visible `:focus-visible` outline like `.footer__links a`.

- [ ] **Step 5: Run until green**

Run: `npm run check` → `0 check(s) failed`.

- [ ] **Step 6: Commit**

```bash
git add src scripts
git commit -m "Add the dark theme switch to the footer"
```

### Task 4: Look at it

- [ ] **Step 1: Screenshot every route in dark at 390px** with a throwaway script in `$TMPDIR` that calls `withBrowser` and `visit(url, { theme: 'dark' }, (evaluate, screenshot) => ...)` (from Task 2). Also shoot the open menu, a hovered ticket on `/`, and the photo browser on `/fotky/`. Read every image.
- [ ] **Step 2: Fix what reads wrong** (a light block that should be an island, a hard-coded white). Re-run `npm run check` after each fix.
- [ ] **Step 3: Commit fixes**, then hand the branch to the user for a phone check on `npm run preview` over the LAN before anything is pushed.
