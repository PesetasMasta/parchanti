# Optional dark theme - design

> Superseded 2026-12-17: the switch and the theme were removed, and dark is left
> to Safari's Adaptive Dark Mode.

2026-12-12. Small change.

## Why

The developer's own idea and signature on the site: white pages are hard on
his eyes. Nobody asked for it, so it is strictly opt-in. The client approved a
black-and-white paper site and that is what every first visit still shows.

## Goals

- A dark theme any visitor can switch on from the footer, with a toggle that
  carries sun / moon icons.
- The choice is remembered on that device.
- No white flash on load for someone who chose dark.

## Non-goals

- Following the phone's light/dark setting. Default is always light. Can be
  added later if asked (decided 2026-12-12).
- Any change to the light theme.

## Anti-goals

- Photos, posters or portraits altered in any way (no inversion, no filter).
- Shadows turning light (glowing cards). Photo scrims follow their band: the
  hero's invert with it, the rest stay dark.
- Changing the menu.

## Approaches

- **Token swap under `html[data-theme="dark"]`** - picked. The site already
  paints almost everything from a handful of tokens in `global.css`, so dark
  is one override block plus a few hard-coded whites moved onto tokens.
- CSS `filter: invert()` on the page - rejected: inverts shadows and scrims,
  photos need a second inversion, slow on iOS.
- Separate dark stylesheet - rejected: duplicates ~1,200 lines that drift.

## Design

- **Split `--ink` by role.** Text and fills swap with the theme. Shadows and
  photo scrims (everything built on `--ink-rgb` at partial alpha over photos
  or as box-shadow) get their own channel that stays dark in both themes.
- **Dark values** (settled in the browser peek, 2026-12-12). Ground becomes
  the existing ink `#1E1B14` (nothing is pure black on this site); text
  becomes `rgb(236 234 228)`. The hero and the footer invert with everything
  else: light bands with dark text, the hero photo fading into light. The
  menu overlay stays dark exactly as in light mode ("the only normal-looking
  thing in light mode"), on a lifted dark `#2E2A22`; so does the dark photo
  browser on /fotky/. Card and box frames go to 2px in `#8F897E` (the full
  light frame read too bold, a dim one too faint); button outlines and focus
  rings keep their full strength. The root past the footer matches the light
  footer.
- **Hard-coded whites onto tokens:** masthead `rgb(255 255 255 / 0.90)`, the
  masthead's top ramp, PhotoBrowser's `--ground-rgb`, the `theme-color` meta
  (updated by script when the theme changes).
- **`color-scheme`** follows the theme (`light` / `dark`) so scrollbars and
  form controls match.
- **Toggle.** In the footer, a pill switch with a sun and a moon, a real
  `<button role="switch" aria-checked>` labelled in Czech ("Tmavý režim").
  Keyboard operable, visible focus.
- **Persistence and no flash.** `localStorage` holds the choice; a tiny inline
  script in `<head>` sets `data-theme` before first paint.
- **Motion.** Switching fades the ground the way the menu does; reduced
  motion switches instantly.
- **Copy.** The "Deliberately single-theme" note in `global.css` and the
  README is rewritten to say light is the default and dark is an opt-in.

## Checks (`scripts/check.mjs`)

- Existing contrast checks also run with `data-theme="dark"`, 320px and 390px.
- The toggle exists in the footer on every page, is a switch, and flips
  `data-theme` and `aria-checked`.
- A stored dark choice is applied before first paint.
- Images carry no filter in either theme.

## Left to the builder

Exact dark hex values, the toggle's drawing and size, the storage key name,
where in the footer the toggle sits.
