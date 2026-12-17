// Assertion harness for the built site.
//
// No test framework on purpose: the deliverable is static HTML and the only
// dependency worth having is a real browser. The suite builds the site so it
// can never check a stale dist/, discovers every generated page, and runs
// every generic check against every page at both 320px (narrowest phone in
// real use) and 390px. Page-specific checks ride along on their route.
//
//   node scripts/check.mjs

import { execFileSync } from 'node:child_process';
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { staticServer } from './serve.mjs';
import { withBrowser } from './lib/browser.mjs';
import { displayWhen, czechDate, upcoming, todayISO, schedule } from '../src/lib/program.js';
import { shortBio } from '../src/lib/short-bio.js';

const DIST = new URL('../dist', import.meta.url).pathname;
const PORT = 4517;

// Where the site is served. Typed out rather than read from astro.config.mjs,
// so a wrong `site` there fails here instead of agreeing with itself.
const ORIGIN = 'https://kolekceparchant.cz';

// The program assertions compare the rendered page against the same file the
// pages render from, so adding a date cannot silently go unchecked.
const program = JSON.parse(readFileSync(new URL('../data/program.json', import.meta.url), 'utf8'));

// The GoOut cache the pages merge ticket links from. Read here so the
// assertions below compare the page against the same two files it was built
// from, rather than against a hand-written expectation that goes stale the
// next time the feed is refreshed.
const goout = JSON.parse(readFileSync(new URL('../data/goout.json', import.meta.url), 'utf8'));

// The productions, read the same way and for the same reason: the deck is
// asserted against the files it is built from, so adding one cannot quietly go
// unchecked. This replaced a hardcoded pair of slugs, which was already stale
// the moment Červánky arrived (2026-09-11).
const PRODUCTIONS_DIR = new URL('../src/content/productions/', import.meta.url);
const productions = readdirSync(PRODUCTIONS_DIR)
  .filter((name) => name.endsWith('.json'))
  .map((name) => ({
    slug: name.replace(/\.json$/, ''),
    ...JSON.parse(readFileSync(new URL(name, PRODUCTIONS_DIR), 'utf8')),
  }))
  .sort((a, b) => a.order - b.order);

// The dates the pages render, merged by the same function from the same two
// files, so a page and its assertion cannot disagree about what is on.
const siteDates = schedule(program.dates, goout, productions.map((production) => ({
  slug: production.slug,
  title: [production.titleLead, production.titleRest].filter(Boolean).join(' '),
})), program.notPublic);

// The group photographs: the homepage hero and /o-nas/ show the same
// set from this one file.
const groupPhotos = JSON.parse(readFileSync(new URL('../src/content/group-photos.json', import.meta.url), 'utf8'));

// --- 0. Program data, before anything is built. `when` is the client's own
// display string and `date`/`time` are the machine-readable fields the pages
// actually render from; they duplicate each other, so they are checked against
// each other. This is what catches a weekday that has drifted off its date -
// the fourteen autumn dates were verified against the 2026 calendar by hand
// once, and this makes that permanent.
{
  const wrong = program.dates
    .map((entry) => ({ entry, derived: displayWhen(entry) }))
    .filter(({ entry, derived }) => entry.when !== derived);
  if (wrong.length) {
    for (const { entry, derived } of wrong) {
      console.error(`  program.json: "${entry.when}" does not match ${entry.date} ${entry.time} (that is "${derived}")`);
    }
    process.exit(1);
  }
  // Not a failure since 2026-12-10: between two batches of dates the site
  // really does show its empty state, and the rest of the suite has to run
  // then too. Said out loud, because it also means the checks on the drum and
  // the date cards have nothing to look at.
  if (upcoming(siteDates).length === 0) {
    console.log(`note  no date from ${todayISO()} on: checking the empty state, not the drum or the date cards`);
  }
}

// --- 1. Build. A check suite that trusts a pre-existing dist/ can pass on
// stale output; building here makes that impossible.
execFileSync('npx', ['astro', 'build'], { stdio: 'inherit' });

// --- 2. Discover routes from what the build actually emitted.
function discoverRoutes(dir, prefix = '/') {
  const routes = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      routes.push(...discoverRoutes(path, `${prefix}${entry}/`));
    } else if (entry === 'index.html') {
      routes.push(prefix);
    } else if (entry === '404.html') {
      routes.push('/404.html');
    }
  }
  return routes.sort();
}

// The full expected set. Astro generates pages, so a route can silently
// disappear while every remaining page still passes - this list is the guard.
// Page tasks extend it as routes land; by the last page task it is complete.
const EXPECTED_ROUTES = [
  '/',
  '/program/',
  '/repertoar/',
  '/soubor/',
  '/o-nas/',
  '/o-prostoru/',
  '/fotky/',
  '/repertoar/rychle-sipy-a-zahada-klubovny/',
  '/repertoar/hra-lasky-a-nahody/',
  // Arrived 2026-09-11, before its own premiere: the first production with a
  // page and no rating, no quotes and no i-divadlo entry.
  '/repertoar/cervanky/',
  // 2026-12-10, when she sent its annotation.
  '/repertoar/tonikova-cesta/',
  '/soubor/prokop-zach/', '/soubor/zuzana-matuskova/', '/soubor/ondrej-stupka/',
  '/soubor/maximilian-dolansky/', '/soubor/maxmilian-kocek/', '/soubor/matous-vysata/',
  '/soubor/aliska/', '/soubor/jiri-dlouhy/', '/soubor/simon-fikar/',
  '/soubor/simon-lorko/', '/soubor/marek-cimbal/',
  // Added 2026-08-31 from the client's own roster: three new guests plus
  // Mikuláš Polák, whom she removed once and has now put back herself.
  '/soubor/mikulas-polak/', '/soubor/ondrej-kapusta/',
  '/soubor/roman-zach/', '/soubor/tomas-turek/',
  // 2026-12-17: credited since 2026-12-10, now with a page of her own.
  '/soubor/agata-zachova/',
  '/404.html',
].sort();

const actualRoutes = discoverRoutes(DIST);
if (JSON.stringify(actualRoutes) !== JSON.stringify(EXPECTED_ROUTES)) {
  const missing = EXPECTED_ROUTES.filter((route) => !actualRoutes.includes(route));
  const extra = actualRoutes.filter((route) => !EXPECTED_ROUTES.includes(route));
  console.error('FAIL  route set mismatch');
  if (missing.length) console.error(`      missing: ${missing.join(' ')}`);
  if (extra.length) console.error(`      unexpected: ${extra.join(' ')}`);
  process.exit(1);
}
console.log(`pass  route set matches (${actualRoutes.length} routes)`);

// The sitemap has to name every page a visitor can open, on the real domain,
// and not the error page.
{
  const read = (name) => readFileSync(join(DIST, name), 'utf8');
  const locations = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  let listed;
  try {
    listed = locations(read('sitemap-index.xml'))
      .flatMap((url) => locations(read(new URL(url).pathname)))
      .sort();
  } catch (error) {
    console.error(`FAIL  sitemap: ${error.message}`);
    process.exit(1);
  }
  const expected = EXPECTED_ROUTES.filter((route) => route !== '/404.html').map((route) => `${ORIGIN}${route}`).sort();
  if (JSON.stringify(listed) !== JSON.stringify(expected)) {
    console.error(`FAIL  sitemap lists ${JSON.stringify(listed)}, expected ${JSON.stringify(expected)}`);
    process.exit(1);
  }
  console.log(`pass  sitemap lists every page (${listed.length} pages)`);
}

// --- 3. Checks. Same shape as the previous suite: an expression evaluated in
// the page, a verify function that returns null (pass) or a problem string.

const GENERIC_CHECKS = [];
function generic(name, expression, verify) {
  GENERIC_CHECKS.push({ name, expression, verify });
}

// For the checks that measure the drum: with no date left to play there is no
// drum, which is right; with dates left, its absence is the failure.
function nothingToPlayOr(problem) {
  return upcoming(siteDates).length === 0 ? null : problem;
}

// Page-specific checks, keyed by route. Extended by later tasks.
const PAGE_CHECKS = {};
function onPage(route, name, expression, verify) {
  (PAGE_CHECKS[route] ??= []).push({ name, expression, verify });
}

generic(
  'page has a title',
  `document.title`,
  (title) => (title && title.trim().length > 0 ? null : `title was ${JSON.stringify(title)}`),
);

generic(
  'Czech diacritics render in both faces',
  `(async () => {
    const probe = document.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;font-size:64px;white-space:pre';
    document.body.append(probe);
    const widthOf = (text, family) => {
      probe.style.fontFamily = family;
      probe.textContent = text;
      return probe.getBoundingClientRect().width;
    };
    // If the face lacks a glyph the browser substitutes silently. Measuring
    // the face against a family that cannot exist catches that: when both
    // render from the same system fallback the widths are identical.
    // Comparing against a named fallback instead (', monospace') does NOT
    // work - an absent glyph resolves through the system fallback, not
    // through the listed family, so the widths differ and a face with no
    // Czech at all passes. Rye passed that way on 2026-08-18 while missing
    // eight letters. Per character, so the report names them.
    // document.fonts.load() forces the fetch first - without it this
    // measurement races the async @font-face load.
    const result = {};
    for (const family of ['"Cutive Mono"', '"Archivo"']) {
      await document.fonts.load('64px ' + family, 'ěščřžůťďňĚŠČŘŽŮŤĎŇ');
      const missing = [...'ěščřžůťďňĚŠČŘŽŮŤĎŇ'].filter((character) =>
        widthOf(character, family) === widthOf(character, '"NoSuchFamily12345"'));
      result[family] = missing;
    }
    probe.remove();
    return JSON.stringify(result);
  })()`,
  (raw) => {
    const result = JSON.parse(raw);
    const broken = Object.entries(result).filter(([, missing]) => missing.length);
    return broken.length
      ? broken.map(([family, missing]) => `${family} lacks ${missing.join(' ')}`).join('; ')
      : null;
  },
);

// Text contrast inside `scope`, an expression for the document or one element
// of it. Shared by the light pass and the dark one, and scoped to the open menu
// or photo browser when those are what is being read.
function contrastExpression(scope = 'document') {
  return `(() => {
    const channel = (value) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    };
    const luminance = (rgb) => {
      const [r, g, b] = rgb.match(/\\d+/g).map(Number);
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };
    const ratio = (a, b) => {
      const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    const backdrop = (el) => {
      for (let node = el; node; node = node.parentElement) {
        const bg = getComputedStyle(node).backgroundColor;
        if (bg && !/rgba\\(0, 0, 0, 0\\)|transparent/.test(bg)) return bg;
      }
      return 'rgb(255, 255, 255)';
    };

    const problems = [];
    for (const el of ${scope}.querySelectorAll('p, li, a, dd, dt, figcaption, small, span, h1, h2, h3, button, blockquote, footer')) {
      if (!el.textContent.trim()) continue;
      if (el.querySelector('p, li, h1, h2, h3, blockquote')) continue; // containers, not leaves
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const size = parseFloat(style.fontSize);
      const weight = Number(style.fontWeight) || 400;
      // WCAG large text: 24px, or 18.66px at 700+.
      const isLarge = size >= 24 || (size >= 18.66 && weight >= 700);
      const contrast = ratio(style.color, backdrop(el));
      const needed = isLarge ? 3 : 4.5;
      if (contrast < needed) {
        problems.push(el.tagName + '.' + (el.className || '?') + ' ' + contrast.toFixed(2) + ':1 needs ' + needed);
      }
    }
    return JSON.stringify([...new Set(problems)].slice(0, 10));
  })()`;
}

function verifyContrast(raw) {
  const problems = JSON.parse(raw);
  return problems.length ? problems.join('; ') : null;
}

generic('text meets WCAG contrast against its ground', contrastExpression(), verifyContrast);

// The colour iOS Safari paints past the end of the page and in the strip under
// its bottom toolbar. WebKit does not read html alone: it blends the body's
// background-color over the root's (LocalFrameView::documentBackgroundColor),
// so an opaque body wins outright - which is how html went ink on 2026-09-15
// and the strip under the footer stayed white. Background images are ignored
// by that blend, so only the two colours are read here too.
generic(
  'the ground past the end of the page is ink, and the page itself is not',
  `(() => {
    const channels = (el) => {
      const [r, g, b, a = 1] = getComputedStyle(el).backgroundColor.match(/[\\d.]+/g).map(Number);
      return { rgb: [r, g, b], alpha: a };
    };
    const html = channels(document.documentElement);
    const body = channels(document.body);
    const blended = html.rgb.map((value, i) => Math.round(body.rgb[i] * body.alpha + value * (1 - body.alpha)));
    return JSON.stringify({
      extended: 'rgb(' + blended.join(', ') + ')',
      main: getComputedStyle(document.querySelector('main')).backgroundColor,
      spacer: getComputedStyle(document.querySelector('.masthead-space')).backgroundColor,
      // Anything between the three boxes is bare root, which is ink now.
      seams: [
        [document.querySelector('.masthead-space'), document.querySelector('main')],
        [document.querySelector('main'), document.querySelector('.footer')],
      ].map(([above, below]) => below.getBoundingClientRect().top - above.getBoundingClientRect().bottom),
    });
  })()`,
  (raw) => {
    const INK = 'rgb(30, 27, 20)';
    const WHITE = 'rgb(255, 255, 255)';
    const { extended, main, spacer, seams } = JSON.parse(raw);
    if (extended !== INK) return `Safari would extend ${extended} past the footer, not the ink`;
    if (main !== WHITE) return `main is ${main}, so the page ground is not white`;
    if (spacer !== WHITE) return `the masthead spacer is ${spacer}, so the root shows through the bar`;
    if (seams.some((gap) => Math.abs(gap) > 0.5)) return `ink shows between the grounded boxes: gaps of ${seams.join('px and ')}px`;
    return null;
  },
);

// --- The dark theme (2026-12-12): an opt-in from the footer, stored on the
// device. Every route is visited again with the choice already stored, at
// both widths, and these run there instead of the light checks.
const DARK_CHECKS = [];
const DARK_PAGE_CHECKS = {};
function dark(name, expression, verify) {
  DARK_CHECKS.push({ name, expression, verify });
}
function darkOnPage(route, name, expression, verify) {
  (DARK_PAGE_CHECKS[route] ??= []).push({ name, expression, verify });
}

// No flash of white for someone who chose dark: the first frame already has
// the theme, which only a classic script in the head, ahead of the styles,
// can promise. A module or deferred script would run after the first paint.
dark(
  'dark: theme applied before first paint',
  `JSON.stringify({
    firstFrame: window.__firstFrameTheme ?? null,
    script: (() => {
      const first = document.head.querySelector('script');
      return first ? { src: first.hasAttribute('src'), type: first.type, reads: first.textContent.includes('parchant-theme') } : null;
    })(),
    beforeStyles: (() => {
      const first = document.head.querySelector('script');
      const style = document.head.querySelector('link[rel="stylesheet"], style');
      return !!first && (!style || !!(first.compareDocumentPosition(style) & Node.DOCUMENT_POSITION_FOLLOWING));
    })(),
  })`,
  (raw) => {
    const { firstFrame, script, beforeStyles } = JSON.parse(raw);
    if (firstFrame !== 'dark') return `the first frame painted with theme ${firstFrame}`;
    if (!script || script.src || script.type === 'module' || !script.reads) return `the head's first script is not the inline theme script: ${JSON.stringify(script)}`;
    if (!beforeStyles) return 'the theme script comes after the styles';
    return null;
  },
);

dark('dark: text meets WCAG contrast against its ground', contrastExpression(), verifyContrast);

// The footer turns light in dark, so the colour Safari extends past it must
// turn with it, or a dark strip shows under a light footer.
dark(
  'dark: the ground past the end of the page is the footer',
  `(() => {
    const channels = (el) => {
      const [r, g, b, a = 1] = getComputedStyle(el).backgroundColor.match(/[\\d.]+/g).map(Number);
      return { rgb: [r, g, b], alpha: a };
    };
    const html = channels(document.documentElement);
    const body = channels(document.body);
    const blended = html.rgb.map((value, i) => Math.round(body.rgb[i] * body.alpha + value * (1 - body.alpha)));
    return JSON.stringify({
      extended: 'rgb(' + blended.join(', ') + ')',
      main: getComputedStyle(document.querySelector('main')).backgroundColor,
      spacer: getComputedStyle(document.querySelector('.masthead-space')).backgroundColor,
      footer: getComputedStyle(document.querySelector('.footer')).backgroundColor,
      seams: [
        [document.querySelector('.masthead-space'), document.querySelector('main')],
        [document.querySelector('main'), document.querySelector('.footer')],
      ].map(([above, below]) => below.getBoundingClientRect().top - above.getBoundingClientRect().bottom),
    });
  })()`,
  (raw) => {
    const LIGHT = 'rgb(236, 234, 228)';
    const DARK = 'rgb(30, 27, 20)';
    const { extended, main, spacer, footer, seams } = JSON.parse(raw);
    if (footer !== LIGHT) return `the footer is ${footer}, not inverted to ${LIGHT}`;
    if (extended !== LIGHT) return `Safari would extend ${extended} past the footer, not ${LIGHT}`;
    if (main !== DARK) return `main is ${main}, not the dark ground`;
    if (spacer !== DARK) return `the masthead spacer is ${spacer}, not the dark ground`;
    if (seams.some((gap) => Math.abs(gap) > 0.5)) return `the root shows between the grounded boxes: gaps of ${seams.join('px and ')}px`;
    return null;
  },
);

// Colour on this site means a photograph, a poster or a person; the theme
// never touches them.
dark(
  'dark: no image carries a filter',
  `JSON.stringify([...document.querySelectorAll('img')].filter((img) => getComputedStyle(img).filter !== 'none').map((img) => img.src))`,
  (raw) => {
    const filtered = JSON.parse(raw);
    return filtered.length ? `filtered: ${filtered.slice(0, 3).join(', ')}` : null;
  },
);

dark(
  'dark: color-scheme and theme-color follow',
  `JSON.stringify({
    scheme: getComputedStyle(document.documentElement).colorScheme,
    meta: document.querySelector('meta[name="theme-color"]').content,
  })`,
  (raw) => {
    const { scheme, meta } = JSON.parse(raw);
    if (scheme !== 'dark') return `color-scheme is ${scheme}`;
    if (meta !== '#1E1B14') return `theme-color is ${meta}`;
    return null;
  },
);

// Settled in the browser peek with the developer: the hero and the footer
// invert with the page, and frames go thinner and softer than the text.
darkOnPage(
  '/',
  'dark: the hero inverts and the frames soften',
  `JSON.stringify({
    hero: getComputedStyle(document.querySelector('.hero')).backgroundColor,
    frame: (() => {
      const card = getComputedStyle(document.querySelector('.production-card'));
      return card.borderTopWidth + ' ' + card.borderTopColor;
    })(),
  })`,
  (raw) => {
    const { hero, frame } = JSON.parse(raw);
    if (hero !== 'rgb(236, 234, 228)') return `the hero is ${hero}`;
    if (frame !== '2px rgb(143, 137, 126)') return `a repertoire card's frame is ${frame}`;
    return null;
  },
);

// The red chip sits on a white ring whatever the card does; in dark that ring
// is the one white that must not follow --white.
darkOnPage(
  '/',
  'dark: the Vstupenky chip keeps its white ring',
  `(() => {
    const chip = document.querySelector('.ticket__bubble--tickets');
    return chip ? getComputedStyle(chip).boxShadow : null;
  })()`,
  (shadow) => {
    if (!shadow) return nothingToPlayOr('no Vstupenky chip on the page');
    return shadow.startsWith('rgb(255, 255, 255)') ? null : `the ring is ${shadow.split(' 0px')[0]}`;
  },
);

// The menu stays exactly as it is in light mode (2026-12-12: "let's menu be
// the same, it's the only normal looking in light mode").
darkOnPage(
  '/',
  'dark: the menu is unchanged',
  `(async () => {
    document.querySelector('.burger').click();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const nav = document.querySelector('.nav');
    const result = {
      background: getComputedStyle(nav).backgroundColor,
      contrast: ${contrastExpression("document.querySelector('.nav')")},
    };
    document.querySelector('.burger').click();
    return JSON.stringify(result);
  })()`,
  (raw) => {
    const { background, contrast } = JSON.parse(raw);
    if (!background.startsWith('rgba(30, 27, 20')) return `the open menu is ${background}, not the light theme's ink`;
    return verifyContrast(contrast);
  },
);

darkOnPage(
  '/soubor/',
  'dark: the photo browser reads',
  `(async () => {
    document.querySelector('[data-browser-open]').click();
    await new Promise((resolve) => setTimeout(resolve, 600));
    return ${contrastExpression("document.querySelector('[data-browser]')")};
  })()`,
  verifyContrast,
);

// The switch that chooses it, in every footer. A real button with the
// switch role, so a screen reader says what it is and whether it is on, and
// a tap target a thumb can hit.
generic(
  'the footer has the theme switch',
  `JSON.stringify([...document.querySelectorAll('.theme-toggle')].map((el) => ({
    inFooter: !!el.closest('.footer'),
    tag: el.tagName,
    role: el.getAttribute('role'),
    checked: el.getAttribute('aria-checked'),
    label: el.getAttribute('aria-label'),
    height: el.getBoundingClientRect().height,
  })))`,
  (raw) => {
    const switches = JSON.parse(raw);
    if (switches.length !== 1) return `${switches.length} theme switches on the page`;
    const [found] = switches;
    if (!found.inFooter) return 'the theme switch is not in the footer';
    if (found.tag !== 'BUTTON' || found.role !== 'switch') return `the switch is a ${found.tag} with role ${found.role}`;
    if (found.checked !== 'false') return `aria-checked is ${found.checked} in light`;
    if (found.label !== 'Tmavý režim') return `the label is ${found.label}`;
    if (found.height < 44) return `the switch is ${found.height}px tall`;
    return null;
  },
);

onPage(
  '/',
  'the switch turns the page dark and remembers it, and back',
  `(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const toggle = document.querySelector('.theme-toggle');
    const read = () => ({
      theme: document.documentElement.dataset.theme ?? null,
      checked: toggle.getAttribute('aria-checked'),
      stored: localStorage.getItem('parchant-theme'),
      meta: document.querySelector('meta[name="theme-color"]').content,
    });
    toggle.click();
    await wait(700);
    const on = read();
    toggle.click();
    await wait(700);
    return JSON.stringify({ on, off: read() });
  })()`,
  (raw) => {
    const { on, off } = JSON.parse(raw);
    const expect = (state, theme, checked, stored, meta) =>
      state.theme === theme && state.checked === checked && state.stored === stored && state.meta === meta;
    if (!expect(on, 'dark', 'true', 'dark', '#1E1B14')) return `after one tap: ${JSON.stringify(on)}`;
    if (!expect(off, null, 'false', null, '#FFFFFF')) return `after two taps: ${JSON.stringify(off)}`;
    return null;
  },
);

// Back and forward on iPhone restore the page as it was left, from Safari's
// page cache, without running the head script again. A theme chosen on the
// next page has to be picked up then, or going back shows the old one.
onPage(
  '/',
  'a page restored from the back/forward cache takes the stored theme',
  `(() => {
    localStorage.setItem('parchant-theme', 'dark');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    const restored = {
      theme: document.documentElement.dataset.theme ?? null,
      checked: document.querySelector('.theme-toggle').getAttribute('aria-checked'),
      meta: document.querySelector('meta[name="theme-color"]').content,
    };
    localStorage.removeItem('parchant-theme');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    const back = document.documentElement.dataset.theme ?? null;
    return JSON.stringify({ restored, back });
  })()`,
  (raw) => {
    const { restored, back } = JSON.parse(raw);
    if (restored.theme !== 'dark' || restored.checked !== 'true' || restored.meta !== '#1E1B14') return `after a restore with dark stored: ${JSON.stringify(restored)}`;
    if (back !== null) return `after a restore with nothing stored the theme is ${back}`;
    return null;
  },
);

// The dark room the photographs open in on /fotky/ stays exactly as in light.
// Dark text on a light room would pass the contrast check, so the room's own
// colours are what is asserted.
darkOnPage(
  '/fotky/',
  'dark: the photo room stays dark',
  `(async () => {
    document.querySelector('[data-browser-open]').click();
    await new Promise((resolve) => setTimeout(resolve, 600));
    const room = document.querySelector('[data-browser]');
    const style = getComputedStyle(room);
    return JSON.stringify({ background: style.backgroundColor, color: style.color, contrast: ${contrastExpression("document.querySelector('[data-browser]')")} });
  })()`,
  (raw) => {
    const { background, color, contrast } = JSON.parse(raw);
    if (!background.startsWith('rgba(30, 27, 20')) return `the room is ${background}`;
    if (color !== 'rgb(255, 255, 255)') return `the room's text is ${color}`;
    return verifyContrast(contrast);
  },
);

darkOnPage(
  '/',
  'dark: the switch shows on',
  `document.querySelector('.theme-toggle')?.getAttribute('aria-checked') ?? null`,
  (checked) => (checked === 'true' ? null : `aria-checked is ${checked} on a dark page`),
);

generic(
  'nothing overflows horizontally',
  `(() => {
    // An element inside something that scrolls or clips cannot widen the
    // page: the scroller absorbs it, the clip cuts it off. The walk stops at
    // body on purpose - body carries overflow-x: hidden to catch exactly this
    // class of bug, so counting it here would exempt every element on the
    // page and leave the check asserting nothing.
    const inScroller = (el) => {
      for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
        if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(node).overflowX)) return true;
      }
      return false;
    };
    // innerWidth is not a safe yardstick: browsers silently widen the layout
    // viewport to absorb unbreakable overflow, so innerWidth grows with the
    // bug. documentElement.clientWidth stays pinned to the requested width.
    const clientWidth = document.documentElement.clientWidth;
    const scrollWidth = document.documentElement.scrollWidth;

    const problems = [];
    if (scrollWidth > clientWidth + 1) {
      problems.push('document scrolls horizontally: scrollWidth ' + scrollWidth + ' > clientWidth ' + clientWidth);
    }
    for (const el of document.querySelectorAll('body *')) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 && box.height === 0) continue;
      if (inScroller(el)) continue;
      if (box.right > clientWidth + 1) problems.push((el.className || el.tagName) + ' right+' + Math.round(box.right - clientWidth));
      if (box.left < -1) problems.push((el.className || el.tagName) + ' left' + Math.round(box.left));
    }
    return JSON.stringify([...new Set(problems)].slice(0, 10));
  })()`,
  (raw) => {
    const problems = JSON.parse(raw);
    return problems.length ? problems.join('; ') : null;
  },
);

// Matched case-insensitively: the client writes her own productions in capitals
// ("ČERVÁNKY"), so a case-sensitive needle would let the very spelling we are
// guarding against walk straight through.
// 'červánky' was removed from this list on 2026-08-17: the premiere was blocked
// because she had never mentioned it, and she has now scheduled it herself.
// 'Mikuláš Polák' was removed on 2026-08-31: she took him off the site once and
// has now put him back herself, as a guest, on the roster she sent. Her call
// both times.
// Hančilová stays out — her name is not needed to list a date, and it is still
// unverified.
generic(
  'no forbidden name appears',
  `JSON.stringify(['Pivařská', 'Aneta Kalertová', 'Višata', 'Hančilová']
     .filter((needle) => document.documentElement.textContent.toLowerCase().includes(needle.toLowerCase())))`,
  (raw) => {
    const found = JSON.parse(raw);
    return found.length
      ? `forbidden on this page: ${found.join(', ')} — removed names must stay removed`
      : null;
  },
);

// The ticket cards render a link only when a date carries a ticket URL. An
// anchor with no href looks like a link, is not one, and is invisible to the
// internal-link check because it has no path to resolve.
generic(
  'no anchor is rendered without a destination',
  `JSON.stringify([...document.querySelectorAll('a')]
     .filter((a) => !a.getAttribute('href')?.trim())
     .map((a) => a.textContent.trim().slice(0, 40)))`,
  (raw) => {
    const dead = JSON.parse(raw);
    return dead.length ? `link-styled elements with no href: ${dead.join(', ')}` : null;
  },
);

generic(
  'page carries real static markup, not script-built content',
  `document.querySelector('main')?.textContent.trim().length ?? document.body.textContent.trim().length`,
  (length) => (length >= 40 ? null : `main text is ${length} chars — social scrapers never run JS, so thin markup previews blank`),
);

// A link to a file - the /fotky/ thumbnails link to the photograph itself,
// for when the browser's script does not run - resolves if the build holds
// that file. A route has to be one the suite expects.
generic(
  'every internal link resolves to a generated route or a built file',
  `JSON.stringify([...document.querySelectorAll('a[href^="/"]')]
     .map((a) => a.getAttribute('href').split('#')[0]))`,
  (raw) => {
    const hrefs = JSON.parse(raw);
    const known = new Set(EXPECTED_ROUTES);
    const dead = [...new Set(hrefs)].filter((href) => {
      const normalised = href.endsWith('/') || href.includes('.') ? href : `${href}/`;
      if (known.has(normalised)) return false;
      const isFile = /\.[a-z0-9]+$/i.test(href) && !href.endsWith('.html');
      return !(isFile && existsSync(join(DIST, decodeURIComponent(href))));
    });
    return dead.length ? `dead internal links: ${dead.join(' ')}` : null;
  },
);

generic(
  'social metadata is present, with absolute URLs',
  `(async () => {
    const image = document.querySelector('meta[property="og:image"]')?.content ?? '';
    // Asked of the build under test, not of the live site.
    const picture = new Image();
    picture.src = image ? new URL(image, location).pathname : '';
    await picture.decode().catch(() => {});
    return JSON.stringify({
      path: location.pathname,
      ogTitle: (document.querySelector('meta[property="og:title"]')?.content ?? '').length,
      description: (document.querySelector('meta[name="description"]')?.content ?? '').length,
      robots: document.querySelector('meta[name="robots"]')?.content ?? null,
      image,
      imageSize: picture.naturalWidth + 'x' + picture.naturalHeight,
      declaredSize: ['width', 'height'].map((side) =>
        document.querySelector('meta[property="og:image:' + side + '"]')?.content).join('x'),
      imageAlt: document.querySelector('meta[property="og:image:alt"]')?.content ?? '',
      url: document.querySelector('meta[property="og:url"]')?.content ?? null,
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
    });
  })()`,
  (raw) => {
    const meta = JSON.parse(raw);
    // A scraper resolves neither a root-relative image nor a relative address:
    // the link then previews with no picture, though the tag is there.
    if (!meta.image.startsWith(`${ORIGIN}/`)) return `og:image is ${JSON.stringify(meta.image)}, not an absolute URL on ${ORIGIN}`;
    // The shape every network shows whole; 0x0 is a file that is not there.
    if (meta.imageSize !== '1200x630') return `og:image is ${meta.imageSize} in the build, not 1200x630`;
    if (meta.declaredSize !== meta.imageSize) return `og:image is declared as ${meta.declaredSize} but is ${meta.imageSize}`;
    if (!meta.imageAlt.includes('Soubor Kolekce Parchant')) return 'og:image:alt must name the company, as the hero photographs do';
    // The error page answers at every missing address, so it has none of its own.
    const expected = meta.path === '/404.html' ? null : `${ORIGIN}${meta.path}`;
    if (meta.url !== expected) return `og:url is ${JSON.stringify(meta.url)}, expected ${JSON.stringify(expected)}`;
    if (meta.canonical !== expected) return `canonical is ${JSON.stringify(meta.canonical)}, expected ${JSON.stringify(expected)}`;
    if (meta.ogTitle < 5) return 'og:title missing';
    if (meta.description < 40) return 'meta description missing or too short';
    if (!/noindex/.test(meta.robots ?? '')) return 'robots noindex is missing — cast list is not confirmed yet';
    return null;
  },
);

onPage('/',
  'nav overlay: closed at rest, opens, a visible control closes it, Escape closes, focus traps',
  `(async () => {
    const burger = document.querySelector('.burger');
    const nav = document.querySelector('#nav');
    const closed = burger.getAttribute('aria-expanded') === 'false' && !nav.hasAttribute('data-open');
    burger.click();
    const opened = burger.getAttribute('aria-expanded') === 'true' && nav.hasAttribute('data-open');
    const dialog = nav.getAttribute('role') === 'dialog' && nav.getAttribute('aria-modal') === 'true';
    // The overlay covers the masthead, so the burger cannot close it and
    // Escape is keyboard-only. On a phone this control is the only way out.
    const closeButton = nav.querySelector('.nav__close');
    const closeVisible = !!closeButton && closeButton.getBoundingClientRect().width > 0;
    closeButton.click();
    const closedByButton = burger.getAttribute('aria-expanded') === 'false' && !nav.hasAttribute('data-open');
    burger.click();
    // Tapping the ground outside the list closes it; tapping a link must not.
    nav.click();
    const closedByBackdrop = burger.getAttribute('aria-expanded') === 'false' && !nav.hasAttribute('data-open');
    burger.click();
    nav.querySelector('.nav__list').click();
    const survivesListClick = nav.hasAttribute('data-open');
    // Same selector the trap itself uses, or the wrap assertions below would
    // be measuring a different list from the one the overlay traps.
    const links = [...nav.querySelectorAll('.nav__close, .nav__link:not([hidden])')];
    // Trap: Tab on the last link wraps to the first, Shift+Tab on the first
    // wraps to the last. The overlay is the entire navigation model.
    links[links.length - 1].focus();
    nav.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    const wrapsForward = document.activeElement === links[0];
    links[0].focus();
    nav.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    const wrapsBack = document.activeElement === links[links.length - 1];
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    const reclosed = burger.getAttribute('aria-expanded') === 'false' && !nav.hasAttribute('data-open');
    const focusReturned = document.activeElement === burger;
    return JSON.stringify({ closed, opened, dialog, closeVisible, closedByButton, closedByBackdrop, survivesListClick, wrapsForward, wrapsBack, reclosed, focusReturned });
  })()`,
  (raw) => {
    const bad = Object.entries(JSON.parse(raw)).filter(([, ok]) => !ok).map(([name]) => name);
    return bad.length ? `failed: ${bad.join(', ')}` : null;
  },
);

onPage('/',
  'nav lists the six section pages in order, and nothing else',
  `JSON.stringify({
    links: [...document.querySelectorAll('#nav a.nav__link')]
      .map((a) => a.getAttribute('href') + '|' + a.textContent.trim()),
    // She asked for a Zpět control 2026-08-31 and reported 2026-09-02 that
    // nobody understood it ("to zpět jsme nepochopili"); it is gone, and the
    // list must stay the six sections alone.
    items: document.querySelectorAll('.nav__list li').length,
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    const expected = [
      '/program/|Program', '/repertoar/|Repertoár', '/soubor/|Soubor',
      '/o-nas/|O Kolekci Parchant', '/o-prostoru/|O prostoru', '/fotky/|Fotky',
    ];
    if (JSON.stringify(r.links) !== JSON.stringify(expected)) return `got ${JSON.stringify(r.links)}`;
    if (r.items !== expected.length) return `menu has ${r.items} items, expected the ${expected.length} sections alone`;
    return null;
  },
);

onPage('/',
  'masthead condenses on scroll and anchors clear the condensed bar',
  `(async () => {
    const masthead = document.querySelector('.masthead');
    const name = document.querySelector('.masthead__name');
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    // Hidden by display, by opacity or by visibility - which one is an
    // implementation detail, and it differs between the scroll-driven path
    // and its stepped fallback.
    const hidden = (el) => {
      const style = getComputedStyle(el);
      return style.display === 'none'
        || style.visibility === 'hidden'
        || parseFloat(style.opacity) === 0;
    };
    // The page may be short while under construction; the behaviour under
    // test is scroll-driven, so guarantee there is somewhere to scroll to.
    document.body.style.minHeight = '300vh';
    window.scrollTo(0, 0);
    await frame(); await frame();
    const fullHeight = masthead.getBoundingClientRect().height;
    const nameVisibleAtTop = !hidden(name);
    // At rest the button is the word and nothing else. Measured as width
    // rather than display, because the scroll-driven path grows the bars from
    // zero instead of switching them on.
    const barsWidthAtTop = document.querySelector('.burger__bars').getBoundingClientRect().width;
    window.scrollTo(0, 600);
    await frame(); await frame(); await new Promise((resolve) => setTimeout(resolve, 350));
    const condensedHeight = masthead.getBoundingClientRect().height;
    const nameHiddenAfterScroll = hidden(name);
    const scrollPaddingTop = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const burger = document.querySelector('.burger');
    const burgerBox = burger.getBoundingClientRect();
    const burgerCondensed = {
      width: burgerBox.width,
      height: burgerBox.height,
      labelHidden: hidden(document.querySelector('.burger__label')),
      barsWidth: document.querySelector('.burger__bars').getBoundingClientRect().width,
      barsVisible: getComputedStyle(document.querySelector('.burger__bars')).display !== 'none',
      name: burger.getAttribute('aria-label') ?? burger.textContent.trim(),
    };
    window.scrollTo(0, 0);
    document.body.style.minHeight = '';
    return JSON.stringify({ fullHeight, nameVisibleAtTop, barsWidthAtTop, condensedHeight, nameHiddenAfterScroll, scrollPaddingTop, burgerCondensed });
  })()`,
  (raw) => {
    const s = JSON.parse(raw);
    if (!s.nameVisibleAtTop) return 'the full lockup name is not visible at the top';
    if (!s.nameHiddenAfterScroll) return 'the name did not drop away when condensed';
    if (s.condensedHeight >= s.fullHeight) return `condensed ${s.condensedHeight}px is not smaller than full ${s.fullHeight}px`;
    // Condensed, the button keeps only its bars. Shrinking a control is easy
    // to overdo, so the tap target and the accessible name are asserted here
    // rather than left to the eye.
    const b = s.burgerCondensed;
    if (!b.labelHidden) return 'the burger still shows its label when condensed';
    if (!b.barsVisible) return 'the burger bars vanished — the button is now unlabelled and unreadable';
    // The bars are the condensed state's own mark. Beside the word they were
    // clutter, which is what this pair is here to keep out.
    if (s.barsWidthAtTop > 0.5) return `the burger shows its bars at rest (${s.barsWidthAtTop}px wide) — at the top it is the word alone`;
    if (b.barsWidth < 20) return `condensed bars are ${b.barsWidth}px wide, too small to read as a control`;
    if (!b.name) return 'the burger has no accessible name once its visible label is hidden';
    if (b.width < 24 || b.height < 24) return `condensed burger is ${b.width}x${b.height}px, under the 24px minimum tap target`;
    // The offset that matters is the condensed height - that is the state in
    // effect once the page has scrolled to an anchor.
    if (s.scrollPaddingTop < s.condensedHeight) return `scroll-padding-top ${s.scrollPaddingTop}px is under the condensed masthead ${s.condensedHeight}px`;
    return null;
  },
);

onPage('/',
  'footer carries the three links and the address, no Facebook',
  `JSON.stringify({
    instagram: Boolean(document.querySelector('.footer a[href*="instagram.com/kolekce_parchant"]')),
    idivadlo: Boolean(document.querySelector('.footer a[href*="i-divadlo.cz/divadlo/kolekce-parchant"]')),
    goout: Boolean(document.querySelector('.footer a[href*="goout.net"]')),
    facebook: Boolean(document.querySelector('a[href*="facebook"]')),
    address: document.querySelector('.footer').textContent.includes('Klimentská 16'),
  })`,
  (raw) => {
    const f = JSON.parse(raw);
    if (!f.instagram || !f.idivadlo || !f.goout) return 'a footer link is missing';
    if (f.facebook) return 'Facebook link present — the client never requested one';
    if (!f.address) return 'address missing from footer';
    return null;
  },
);

onPage('/',
  'homepage carries TheaterGroup JSON-LD and a favicon link',
  `JSON.stringify({
    schemaType: JSON.parse(document.querySelector('script[type="application/ld+json"]')?.textContent ?? '{}')['@type'] ?? null,
    favicon: document.querySelector('link[rel="icon"]')?.getAttribute('href') ?? null,
  })`,
  (raw) => {
    const m = JSON.parse(raw);
    if (m.schemaType !== 'TheaterGroup') return `schema @type was ${JSON.stringify(m.schemaType)}`;
    if (m.favicon !== '/favicon.svg') return `favicon href was ${JSON.stringify(m.favicon)}`;
    return null;
  },
);

onPage('/',
  'hero: name, no claim slot, verbatim pitch, Program CTA',
  `JSON.stringify({
    title: document.querySelector('.hero__title')?.textContent.trim(),
    claim: Boolean(document.querySelector('.hero__claim')),
    pitch: document.querySelector('.hero__pitch')?.textContent.trim(),
    cta: document.querySelector('.hero a.button')?.getAttribute('href'),
    // The photographs belong to the reel, not to a slide, so they stay still
    // while the slides travel. The band's height comes from the first slide
    // staying in flow, which the photograph broke once by becoming the reel's
    // first child - hence the height assertion.
    photos: [...document.querySelectorAll('.hero img')].map((img) => ({
      src: img.getAttribute('src'),
      alt: img.alt,
    })),
    photoInSlide: Boolean(document.querySelector('.hero__slide img')),
    bandHeight: document.querySelector('.hero').getBoundingClientRect().height,
  })`,
  (raw) => {
    const hero = JSON.parse(raw);
    if (hero.title !== 'Kolekce Parchant') return `hero title was ${JSON.stringify(hero.title)}`;
    // The slot was held open for a line from her until she said "už ne" on
    // 2026-12-10.
    if (hero.claim) return 'the claim slot is back — she no longer wants a line under the name';
    // Her verbatim copy, character-exact, including the missing comma.
    const pitch = 'Divadelní soubor, který se nebojí provokovat. Jsme tu abychom bourali hranice a vytvářeli nezapomenutelné zážitky!';
    if (hero.pitch !== pitch) return `pitch was ${JSON.stringify(hero.pitch)}`;
    if (hero.cta !== '/program/') return `CTA href was ${JSON.stringify(hero.cta)}`;
    const srcs = JSON.stringify(hero.photos.map((photo) => photo.src));
    const expected = JSON.stringify(groupPhotos.map((photo) => photo.src));
    if (srcs !== expected) return `the hero turns through ${srcs}, expected ${expected}`;
    if (hero.photoInSlide) return 'the hero photographs must sit behind the reel, not inside a slide that travels';
    // Group photographs since 2026-12-10: they show the company, so naming a
    // production in one would be a misattribution.
    if (hero.photos.some((photo) => !photo.alt.includes('Soubor Kolekce Parchant'))) return 'every hero photograph alt must name the company';
    if (hero.bandHeight < 200) return `the hero band is ${hero.bandHeight}px tall — no slide is in flow`;
    return null;
  },
);

onPage('/',
  'hero turns through three slides, one per section, each with its own button',
  `JSON.stringify({
    slides: [...document.querySelectorAll('.hero__slide')].map((slide) => ({
      on: slide.hasAttribute('data-on'),
      href: slide.querySelector('a.button')?.getAttribute('href'),
    })),
    // The identity slide is the one in flow, so it sets the height and the
    // strip cannot resize as it turns.
    firstInFlow: getComputedStyle(document.querySelector('.hero__slide')).position === 'relative',
    // Turning it by hand: one control per slide, the showing one marked, and
    // a target a thumb can actually hit.
    dots: [...document.querySelectorAll('.hero__dot')].map((dot) => ({
      label: dot.getAttribute('aria-label'),
      current: dot.hasAttribute('aria-current'),
      size: Math.round(dot.getBoundingClientRect().width),
    })),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (r.slides.length !== 3) return `expected 3 slides, got ${r.slides.length}`;
    const on = r.slides.filter((s) => s.on).length;
    if (on !== 1) return `${on} slides are showing at rest, expected exactly 1`;
    if (!r.slides[0].on) return 'the identity slide must be the one showing at rest';
    const hrefs = r.slides.map((s) => s.href);
    const wanted = ['/program/', '/repertoar/', '/soubor/'];
    if (JSON.stringify(hrefs) !== JSON.stringify(wanted)) return `slide buttons point at ${JSON.stringify(hrefs)}`;
    if (!r.firstInFlow) return 'the first slide is not in flow, so the strip will resize as it turns';
    if (r.dots.length !== r.slides.length) return `${r.dots.length} controls for ${r.slides.length} slides`;
    if (r.dots.filter((d) => d.current).length !== 1) return 'exactly one control must be marked as the one showing';
    if (!r.dots[0].current) return 'the control marked current is not the slide showing at rest';
    if (r.dots.some((d) => !d.label)) return 'a control has no accessible name';
    if (r.dots.some((d) => d.size < 44)) return `smallest control is ${Math.min(...r.dots.map((d) => d.size))}px, under the 44px tap target`;
    return null;
  },
);

onPage('/',
  'the group photographs change with the reel, and only the next one is fetched ahead',
  `(async () => {
    const images = [...document.querySelectorAll('.hero__photo img')];
    const state = () => ({
      on: images.findIndex((img) => img.hasAttribute('data-on')),
      showing: images.filter((img) => img.hasAttribute('data-on')).length,
      unhidden: images.filter((img) => !img.hidden).length,
    });
    const until = async (test) => {
      for (let attempt = 0; attempt < 60 && !test(); attempt += 1) await new Promise((r) => setTimeout(r, 50));
    };
    const start = state();
    document.querySelectorAll('.hero__dot')[1].click();
    await until(() => state().on !== start.on);
    const after = state();
    // Back to the first slide: the checks after this one read the reel at rest.
    document.querySelectorAll('.hero__dot')[0].click();
    await until(() => state().on !== after.on);
    return JSON.stringify({
      start, after,
      lazy: images.slice(1).every((img) => img.getAttribute('loading') === 'lazy' || !img.hidden),
      firstEager: images[0].getAttribute('loading') === 'eager',
    });
  })()`,
  (raw) => {
    const r = JSON.parse(raw);
    if (r.start.showing !== 1 || r.after.showing !== 1) return `${r.start.showing} then ${r.after.showing} photographs are showing, expected exactly 1`;
    if (r.after.on === r.start.on) return 'turning the reel did not change the photograph';
    if (!r.firstEager) return 'the first photograph must load right away';
    if (!r.lazy) return 'a photograph nobody has got to is not lazy';
    // Showing, plus the one after it. Anything more is downloaded for nobody.
    if (r.start.unhidden > 2) return `${r.start.unhidden} photographs are fetched before the reel has turned`;
    return null;
  },
);

onPage('/',
  'repertoire card: the same 3px ink rule on the card and on the poster, the title inside the card',
  `JSON.stringify([...document.querySelectorAll('.deck__face:not(.deck__face--back)')].map((face) => {
    const card = getComputedStyle(face);
    const poster = face.querySelector('.production-card__picture img');
    const title = face.querySelector('.production-card__title');
    return {
      title: title.textContent.replace(/\\s+/g, ' ').trim(),
      posterFrame: parseFloat(getComputedStyle(poster).borderTopWidth),
      posterColour: getComputedStyle(poster).borderTopColor,
      cardFrame: parseFloat(card.borderTopWidth),
      cardColour: card.borderTopColor,
      cardGround: card.backgroundColor,
      padding: parseFloat(card.paddingLeft),
      titleBelow: title.offsetTop >= poster.parentElement.offsetTop + poster.parentElement.offsetHeight,
      titleInside: title.offsetTop + title.offsetHeight <= face.clientHeight,
    };
  }))`,
  (raw) => {
    const INK = 'rgb(30, 27, 20)';
    for (const card of JSON.parse(raw)) {
      // The bold poster frame with a white one round it was live for one
      // evening: "nelíbí se mi ty rámečky u těch plakátů. To bych nechala tak
      // jak to bylo" (2026-12-10). Thinner than this is her fallback.
      if (card.posterColour !== INK || card.posterFrame !== 3) return `${card.title}: the poster's rule is ${card.posterFrame}px ${card.posterColour}, not 3px of ink`;
      if (card.cardColour !== INK || card.cardFrame !== 3) return `${card.title}: the card's rule is ${card.cardFrame}px ${card.cardColour}, not 3px of ink`;
      if (card.cardGround !== 'rgb(255, 255, 255)' || card.padding !== 20) return `${card.title}: ${card.padding}px of ${card.cardGround} round the poster, expected 20px of white`;
      if (!card.titleBelow || !card.titleInside) return `${card.title}: the title must sit under the poster and inside the card`;
    }
    return null;
  },
);

// The seam-dither mask decode check lived here until 2026-09-15. It probed
// the only two mask images on the site - .next::before and .footer::before -
// to catch an asset that is declared but does not decode, since a dead mask
// masks nothing and silently paints a hard block of ink. Both seams were
// removed that day ("dejme pryc uplne gradient zpode hero a nad footer"), so
// there is nothing left for it to probe. The tiles and the make-dither.sh that
// built them were deleted on 2026-12-10. Restore all of it from git if a mask
// ever comes back.

onPage('/',
  'next-performance strip sits below the hero and shows the next date still to be played',
  `JSON.stringify({
    belowHero: (() => {
      const strip = document.querySelector('.next');
      const hero = document.querySelector('.hero');
      return Boolean(strip && hero
        && strip.getBoundingClientRect().top >= hero.getBoundingClientRect().top);
    })(),
    emptyVisible: Boolean(document.querySelector('.next__empty')),
    cards: document.querySelectorAll('.next .ticket').length,
    // Read off the slide that is first in DOM order, not off whichever one
    // the drum happens to be showing: the strip turns by itself, so anything
    // asserted about "the visible one" would depend on how long the harness
    // took to get here. Slot 0 is built as the soonest date; that is the
    // invariant worth pinning.
    title: document.querySelector('.next .drum__slide[data-index="0"] .ticket__title')?.textContent.replace(/\\s+/g, ' ').trim(),
    time: document.querySelector('.next .drum__slide[data-index="0"] .ticket__time')?.textContent.trim(),
    day: document.querySelector('.next .drum__slide[data-index="0"] .ticket__day')?.textContent.trim(),
    poster: Boolean(document.querySelector('.next .drum__slide[data-index="0"] .ticket__poster img, .next .drum__slide[data-index="0"] .ticket__poster-blank')),
    dots: [...document.querySelectorAll('.drum__dot')].map((dot) => ({
      label: dot.getAttribute('aria-label'),
      current: dot.hasAttribute('aria-current'),
      size: Math.round(dot.getBoundingClientRect().width),
    })),
    clipped: getComputedStyle(document.querySelector('.drum__window') || document.body).overflowX,
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    const next = upcoming(siteDates)[0];
    if (!r.belowHero) return 'the strip must sit below the first screen, not above it';
    // Both states are asserted here, so the empty state stays covered when the
    // season ends and every date has been played.
    if (!next) {
      if (!r.emptyVisible) return 'nothing left to play, so the empty state must be shown rather than a blank box';
      return r.cards === 0 ? null : `expected no tickets, got ${r.cards}`;
    }
    if (r.emptyVisible) return 'dates are still to come, but the empty state is showing';
    // The drum turns through the next few dates. Six is the cap in
    // index.astro; fewer than six left to play means fewer slides.
    const wanted = Math.min(upcoming(siteDates).length, 6);
    if (r.cards !== wanted) return `expected ${wanted} dates in the drum, got ${r.cards}`;
    // Off-window slides are translated a whole width sideways, so the window
    // has to clip them or the page scrolls.
    if (!/(hidden|clip)/.test(r.clipped)) return `the drum window does not clip its slides (overflow-x: ${r.clipped})`;
    if (r.dots.length !== r.cards) return `${r.dots.length} controls for ${r.cards} dates`;
    if (r.dots.filter((d) => d.current).length !== 1) return 'exactly one control must be marked as the one showing';
    if (r.dots.some((d) => !d.label)) return 'a control has no accessible name';
    if (r.dots.some((d) => d.size < 44)) return `smallest control is ${Math.min(...r.dots.map((d) => d.size))}px, under the 44px tap target`;
    // The bug this exists for: the strip used to render dates[0], so it would
    // have advertised 17. 9. from 18. 9. onwards with nobody noticing.
    if (r.day !== czechDate(next.date)) return `shows ${JSON.stringify(r.day)}, but the next date still to be played is ${czechDate(next.date)}`;
    if (r.time !== next.time) return `shows ${JSON.stringify(r.time)}, expected ${JSON.stringify(next.time)}`;
    if (!r.title?.includes(next.title.split(' ')[0])) return `title was ${JSON.stringify(r.title)}, expected ${JSON.stringify(next.title)}`;
    if (!r.poster) return 'the mini-poster slot she asked for is missing';
    return null;
  },
);

onPage('/',
  'repertoire deck: the productions with pages link to them, the rest are title-only',
  `JSON.stringify({
    // Off .deck__card, not off .production-card: a card that turns over has
    // two of those inside it, and counting faces is not counting plays.
    cards: [...document.querySelectorAll('.deck__card')].map((card) => ({
      href: card.querySelector('a')?.getAttribute('href') ?? null,
      title: card.querySelector('.production-card__title')?.textContent.replace(/\\s+/g, ' ').trim(),
      // A card with a blurb turns over; one without must not pretend to.
      turns: Boolean(card.querySelector('[data-flip]')),
      blurb: card.querySelector('.deck__blurb')?.textContent.trim() ?? null,
    })),
    // Exactly one card is dealt: the rest are stacked behind it and must be
    // out of the tab order and out of the accessibility tree, or three hidden
    // "Více o inscenaci" links sit under the visible one.
    exposed: [...document.querySelectorAll('.deck__card')].filter((card) => card.getAttribute('aria-hidden') === 'false').length,
    inertBehind: [...document.querySelectorAll('.deck__card')].slice(1).every((card) => card.inert),
    // The drag is the whole interaction and a keyboard has no drag, so these
    // are not decoration - without them the deck is unusable without a mouse.
    controls: [...document.querySelectorAll('.deck__step')].map((button) => ({
      // The label, not the glyph. They became arrows on 2026-09-09, so the
      // text content is now "‹" and says nothing to a screen reader; the
      // accessible name has to come from aria-label and the assertion has to
      // read the same thing a screen reader would.
      name: button.getAttribute('aria-label') || button.textContent.trim(),
      height: Math.round(button.getBoundingClientRect().height),
    })),
    live: document.querySelector('[data-deck-live]')?.getAttribute('aria-live'),
    announced: document.querySelector('[data-deck-live]')?.textContent.trim(),
    counted: document.querySelector('[data-deck-count]')?.textContent.trim(),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    const linked = productions.map((production) => `/repertoar/${production.slug}/`);
    // Everything she plays that has no page yet, taken from her own dates -
    // the same derivation the page makes, so the two cannot drift.
    const bare = [...new Set(program.dates.filter((d) => !d.slug).map((d) => d.title))];
    if (r.cards.length !== linked.length + bare.length) {
      return `expected ${linked.length + bare.length} cards, got ${r.cards.length}`;
    }
    const hrefs = r.cards.slice(0, linked.length).map((c) => c.href);
    if (JSON.stringify(hrefs) !== JSON.stringify(linked)) return `linked cards point at ${JSON.stringify(hrefs)}`;
    // The point of the title-only card: it must not link anywhere, because
    // there is nowhere for it to go, and it must still say which play it is.
    for (const card of r.cards.slice(linked.length)) {
      if (card.href) return `${JSON.stringify(card.title)} has no page but links to ${card.href}`;
      if (!bare.includes(card.title)) return `unexpected title-only card ${JSON.stringify(card.title)}`;
    }
    if (r.exposed !== 1) return `${r.exposed} cards are exposed at rest, expected exactly the one on top`;
    // The reverse carries the production's own blurb. A card with no blurb to
    // show has no back and no button offering one. A production WITH a page can
    // be without one too, so this keys off the data rather than the page.
    for (const [index, production] of productions.entries()) {
      const card = r.cards[index];
      if (production.blurb) {
        if (!card.turns) return `${JSON.stringify(card.title)} has a blurb but no way to turn it over`;
        if (!card.blurb) return `${JSON.stringify(card.title)} turns over onto nothing`;
      } else if (card.turns) {
        return `${JSON.stringify(card.title)} offers a description it does not have`;
      }
    }
    for (const card of r.cards.slice(linked.length)) {
      if (card.turns) return `${JSON.stringify(card.title)} offers a description it does not have`;
    }
    if (!r.inertBehind) return 'the cards behind the top one are not inert, so their links are still tabbable';
    if (r.controls.length !== 2) return `${r.controls.length} deck controls, expected back and forward`;
    if (r.controls.some((c) => !c.name)) return 'a deck control has no accessible name';
    if (r.controls.some((c) => c.height < 44)) return `smallest deck control is ${Math.min(...r.controls.map((c) => c.height))}px, under the 44px tap target`;
    if (r.live !== 'polite') return 'the deck does not announce which card it dealt';
    // "3 / 4" alone does not say what was dealt, so the announcement carries
    // the title even though the visible count does not.
    if (!r.announced) return 'the deck announces nothing';
    if (!r.announced.includes(r.cards[0].title)) {
      return `the deck announces ${JSON.stringify(r.announced)}, which does not name the card on top`;
    }
    // The count is written by script; empty means the deck never initialised.
    if (!r.counted?.startsWith('1 /')) return `the deck opens on ${JSON.stringify(r.counted)}, expected the first card`;
    return null;
  },
);

onPage('/',
  "the ticket's shadow is the repertoire cards' shadow, and the drum does not clip it",
  // The drum window has to clip horizontally, or the dates either side of the
  // one showing bleed into view. Vertically it must not: a 0 10px 24px shadow
  // reaches 34px below the card, and clipping that to a few pixels leaves a
  // hard line under the edge that reads as a reflection rather than as depth.
  // Both numbers are read off the live page, so changing the shadow without
  // changing the room made for it fails here.
  `(() => {
    const ticket = document.querySelector('.next .ticket');
    if (!ticket) return 'null';
    const win = document.querySelector('.drum__window');
    const face = document.querySelector('.deck__face');
    const px = (shadow) => (shadow.match(/-?[\\d.]+px/g) || []).slice(0, 3).map(parseFloat);
    const ticketShadow = getComputedStyle(ticket).boxShadow;
    const [, offsetY, blur] = px(ticketShadow);
    const style = getComputedStyle(win);
    // The clip is the padding box. Any slide not showing has to be fully
    // outside it, or the room made for the shadow shows the next date through.
    const clip = win.getBoundingClientRect();
    const strays = [...document.querySelectorAll('.drum__slide')]
      .filter((slide) => slide.getAttribute('aria-hidden') === 'true')
      .map((slide) => slide.getBoundingClientRect())
      .filter((r) => r.right > clip.left + 0.5 && r.left < clip.right - 0.5)
      .length;
    return JSON.stringify({
      ticketShadow,
      deckShadow: getComputedStyle(face).boxShadow,
      reach: offsetY + blur,
      sideways: blur / 2,
      padBottom: parseFloat(style.paddingBottom),
      padTop: parseFloat(style.paddingTop),
      padSide: parseFloat(style.paddingLeft),
      clipX: style.overflowX,
      strays,
    });
  })()`,
  (raw) => {
    const r = JSON.parse(raw);
    if (!r) return nothingToPlayOr('no ticket in the strip');
    if (r.ticketShadow === 'none') return 'the ticket carries no shadow';
    if (r.ticketShadow !== r.deckShadow) {
      return `the ticket's shadow (${r.ticketShadow}) is not the repertoire card's (${r.deckShadow})`;
    }
    if (!/(hidden|clip)/.test(r.clipX)) return `the drum window stopped clipping sideways (overflow-x: ${r.clipX})`;
    if (r.padBottom < r.reach) {
      return `the shadow reaches ${r.reach}px below the card but the window only leaves ${r.padBottom}px, so it is clipped into a hard line`;
    }
    // Sideways the shadow only reaches half the blur, since it has no
    // horizontal offset - but nothing of it may be cut, or the fade ends on a
    // straight vertical edge.
    if (r.padSide < r.sideways) {
      return `the shadow spreads ${r.sideways}px sideways but the window only leaves ${r.padSide}px, so it ends on a hard edge`;
    }
    if (r.padTop < r.sideways) {
      return `the shadow spreads ${r.sideways}px above the card but the window only leaves ${r.padTop}px`;
    }
    // The room above is only worth having if it stays empty.
    if (r.strays) return `${r.strays} off-window date(s) show through the room left for the shadow`;
    return null;
  },
);

onPage('/',
  'the drum can be turned without a drag, and the whole ticket is the target',
  // The drag is invisible and a keyboard has no gesture for it, so the arrows
  // are the only way the strip is worked on a desktop. The ticket's link is
  // stretched over the card rather than left on the title, so what is asserted
  // is the covered area, not the anchor's own box.
  `(async () => {
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const current = () => [...document.querySelectorAll('.drum__dot')].findIndex((d) => d.hasAttribute('aria-current'));
    const next = document.querySelector('[data-drum-next]');
    const prev = document.querySelector('[data-drum-prev]');
    if (!document.querySelector('[data-drum]')) return 'null';
    if (!next || !prev) return JSON.stringify({ arrows: false });
    const start = current();
    next.click(); await frame();
    const afterNext = current();
    prev.click(); await frame();
    const afterPrev = current();
    const ticket = document.querySelector('.next .drum__slide[data-index="0"] .ticket');
    const link = ticket.querySelector('.ticket__title a');
    // elementFromPoint only sees the viewport, and the strip sits below the
    // first screen. Without this the hit test reads null and the assertion
    // fails on where the card is rather than on what covers it.
    ticket.scrollIntoView({ block: 'center' });
    await frame();
    const box = ticket.getBoundingClientRect();
    const hit = link
      ? document.elementFromPoint(box.left + box.width - 6, box.top + 8)
      : null;
    return JSON.stringify({
      arrows: true,
      start, afterNext, afterPrev,
      shown: getComputedStyle(next).display !== 'none',
      sizes: [next.getBoundingClientRect().width, next.getBoundingClientRect().height],
      names: [prev.getAttribute('aria-label'), next.getAttribute('aria-label')],
      cornerIsLink: hit ? Boolean(hit.closest('a')) : null,
      hasLink: Boolean(link),
    });
  })()`,
  (raw) => {
    const r = JSON.parse(raw);
    if (!r) return nothingToPlayOr('the drum is missing');
    if (!r.arrows) return 'the drum has no arrows, so it can only be worked by dragging it';
    if (r.afterNext === r.start) return 'the next arrow did not turn the drum';
    if (r.afterPrev !== r.start) return `the back arrow did not return to ${r.start} (landed on ${r.afterPrev})`;
    if (r.names.some((name) => !name)) return `an arrow has no accessible name: ${JSON.stringify(r.names)}`;
    // Below 40rem they are hidden on purpose: six dots at 44px already fill a
    // phone. Hidden and squeezed look the same on a tape measure and are not
    // the same bug, so the two cases are told apart rather than merged.
    if (r.shown && Math.min(...r.sizes) < 44) return `an arrow is ${r.sizes.join('x')}px, under the 44px tap target`;
    if (!r.shown && Math.max(...r.sizes) > 0) return `an arrow is hidden but still occupies ${r.sizes.join('x')}px`;
    if (r.hasLink && !r.cornerIsLink) {
      return 'the ticket has a production page but its far corner is not part of the link — the card is not the tap target';
    }
    return null;
  },
);

onPage('/program/',
  'program lists every date still to be played, as title over time over date',
  `JSON.stringify({
    heading: document.querySelector('.page-heading')?.textContent.trim(),
    emptyVisible: Boolean(document.querySelector('.program__empty')),
    accessNote: document.body.textContent.includes('Prostor není bezbariérový'),
    cards: [...document.querySelectorAll('.ticket')].map((card) => ({
      title: card.querySelector('.ticket__title')?.textContent.replace(/\\s+/g, ' ').trim(),
      time: card.querySelector('.ticket__time')?.textContent.trim(),
      day: card.querySelector('.ticket__day')?.textContent.trim(),
      meta: card.querySelector('.ticket__tags')?.textContent.replace(/\\s+/g, ' ').trim() || null,
      poster: Boolean(card.querySelector('.ticket__poster img, .ticket__poster-blank')),
      links: [...card.querySelectorAll('a')].map((a) => a.getAttribute('href')),
    })),
  })`,
  (raw) => {
    const p = JSON.parse(raw);
    const dates = upcoming(siteDates);
    if (p.heading !== 'Program') return `heading was ${JSON.stringify(p.heading)}`;
    if (!p.accessNote) return 'the accessibility line she asked for is missing';
    if (!dates.length) {
      if (!p.emptyVisible) return 'no dates left to play, so the empty state must be shown';
      return p.cards.length === 0 ? null : `expected no cards, got ${p.cards.length}`;
    }
    if (p.emptyVisible) return 'dates exist, but the empty state is showing';
    if (p.cards.length !== dates.length) {
      return `${p.cards.length} cards for ${dates.length} dates still to be played`;
    }
    for (const [index, date] of dates.entries()) {
      const card = p.cards[index];
      // Title, time and date each in their own line, stacked - not one run of
      // text (client, 2026-08-31).
      if (card.time !== date.time) return `card ${index + 1} time is ${JSON.stringify(card.time)}, expected ${JSON.stringify(date.time)}`;
      if (card.day !== czechDate(date.date)) return `card ${index + 1} date is ${JSON.stringify(card.day)}, expected ${JSON.stringify(czechDate(date.date))}`;
      if (!card.poster) return `card ${index + 1} has no mini-poster slot`;
      // A production with a page is reachable from its date; one without a
      // page must not link anywhere, least of all to a route that does not exist.
      const expected = date.slug ? [`/repertoar/${date.slug}/`] : [];
      const internal = card.links.filter((href) => href?.startsWith('/'));
      if (JSON.stringify(internal) !== JSON.stringify(expected)) {
        return `card ${index + 1} (${date.title}) links ${JSON.stringify(internal)}, expected ${JSON.stringify(expected)}`;
      }
      // Running time and age come from the production, so only dates with a
      // page can carry them.
      if (!date.slug && card.meta) return `card ${index + 1} (${date.title}) has no page, so it cannot show ${JSON.stringify(card.meta)}`;
    }
    // The running times and ages she gave, on every card of that production.
    // Only the productions that have a date left can be looked at here; the
    // same numbers are asserted on the production pages whatever is on.
    const given = { 'Rychlé šípy': ['60 min', '0+'], 'Hra lásky': ['80 min', '12+'], 'Ale ty červánky': ['60 min', '15+'], 'Toníkova cesta': ['3+'] };
    for (const card of p.cards) {
      const tags = Object.entries(given).find(([start]) => card.title.startsWith(start))?.[1] ?? [];
      const missing = tags.filter((tag) => !card.meta?.includes(tag));
      if (missing.length) return `${card.title} must show ${missing.join(' and ')}: got ${JSON.stringify(card.meta)}`;
    }
    return null;
  },
);

onPage('/program/',
  'ticket links come from GoOut, and only for the dates GoOut actually has',
  `JSON.stringify([...document.querySelectorAll('.ticket')].map((card) => {
    const link = [...card.querySelectorAll('a')].find((a) => /goout\\.net/.test(a.getAttribute('href') ?? ''));
    return {
      day: card.querySelector('.ticket__day')?.textContent.trim(),
      href: link?.getAttribute('href') ?? null,
      label: link?.textContent.trim() ?? null,
      state: card.getAttribute('data-state'),
    };
  }))`,
  (raw) => {
    const cards = JSON.parse(raw);
    // Merged the same way the page merges it. Since 2026-11-20 most dates
    // come from GoOut itself, but the hand-kept ones (any production GoOut
    // does not list yet) still often have no ticket there,
    // and the thing worth pinning is that those render NO link: a "Vstupenky"
    // that goes nowhere is the failure this whole arrangement exists to avoid.
    const merged = upcoming(siteDates);
    if (cards.length !== merged.length) return `${cards.length} cards for ${merged.length} dates`;

    for (const [index, entry] of merged.entries()) {
      const card = cards[index];
      if (entry.url) {
        if (card.href !== entry.url) return `${entry.date}: ticket link is ${JSON.stringify(card.href)}, expected ${JSON.stringify(entry.url)}`;
        if (card.label !== 'Vstupenky') return `${entry.date}: ticket link reads ${JSON.stringify(card.label)}`;
      } else if (card.href) {
        return `${entry.date} has no ticket on GoOut, but the page links to ${JSON.stringify(card.href)}`;
      }
      if (card.state !== entry.state) return `${entry.date}: card is marked ${JSON.stringify(card.state)}, expected ${JSON.stringify(entry.state)}`;
    }

    // The site is Czech and the feeder answers in English URLs, so the locale
    // swap is load-bearing rather than cosmetic.
    const english = cards.filter((card) => card.href?.includes('/en/'));
    if (english.length) return `${english.length} ticket link(s) still point at the English GoOut page`;

    // Not a coverage requirement - it is fine and expected for GoOut to be
    // missing dates - but a total of zero means the merge has silently stopped
    // matching, which looks identical to "GoOut has nothing" from the page.
    // With no date left to play there is nothing to match.
    if (merged.length && !merged.some((entry) => entry.url)) {
      return 'no date resolved a ticket link at all — either GoOut is empty or withTickets has stopped matching';
    }
    return null;
  },
);

onPage('/repertoar/',
  'every production listed in her order, blurbs verbatim',
  `JSON.stringify({
    slugs: [...document.querySelectorAll('[data-slug]')].map((el) => el.dataset.slug),
    hasCorrectedWording: document.body.textContent.includes('v nové verzi'),
    hasOldSlip: document.body.textContent.includes('v nové size'),
    detailLinks: [...document.querySelectorAll('[data-slug] a')].map((a) => a.getAttribute('href')),
    hraSplit: Boolean(document.querySelector('[data-slug="hra-lasky-a-nahody"] .production-title__rest')),
    sipySplit: Boolean(document.querySelector('[data-slug="rychle-sipy-a-zahada-klubovny"] .production-title__rest')),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    // Derived from the files, in their own `order`, so a production added to
    // the collection cannot go unlisted without this failing. It was a
    // hardcoded pair until Červánky arrived (2026-09-11) and broke it.
    const expected = productions.map((production) => production.slug);
    if (JSON.stringify(r.slugs) !== JSON.stringify(expected)) return `slugs were ${JSON.stringify(r.slugs)}`;
    // Inverted 2026-09-09 under the rule that reverses the old verbatim one:
    // her text is proofread, so a regression back to the slip is what fails.
    if (!r.hasCorrectedWording) {
      return "the corrected string 'v nové verzi' is missing from the blurb";
    }
    if (r.hasOldSlip) {
      return "'v nové size' is back — it was corrected to 'v nové verzi' on 2026-09-09";
    }
    const missing = expected.map((slug) => `/repertoar/${slug}/`)
      .filter((href) => !r.detailLinks.includes(href));
    if (missing.length) return `no link to ${missing.join(', ')}`;
    // "hra lásky a náhody musí být velký nadpis" (2026-08-31, item 7). The
    // whole phrase is the name, so it must not be split into a title and a
    // half-size subtitle the way the two-part šípy title is.
    if (r.hraSplit) return 'Hra lásky a náhody is still set as a title plus a subtitle — the whole phrase is the heading';
    if (!r.sipySplit) return 'Rychlé šípy has a real subtitle and must keep the two sizes';
    return null;
  },
);

// The listing and each production page render the same upcoming dates, from
// the same file and the same filter. Compared as ISO dates, so a date the
// build should have retired, or one dropped from the listing, fails here.
function expectedPlaydates(slug) {
  return upcoming(siteDates).filter((entry) => entry.slug === slug).map((entry) => entry.date);
}

onPage('/repertoar/',
  'every production lists its upcoming dates',
  `JSON.stringify(Object.fromEntries([...document.querySelectorAll('[data-slug]')].map((el) => [
    el.dataset.slug,
    [...el.querySelectorAll('.playdates__date')].map((a) => a.dataset.date),
  ])))`,
  (raw) => {
    const listed = JSON.parse(raw);
    for (const { slug } of productions) {
      const expected = expectedPlaydates(slug);
      if (JSON.stringify(listed[slug]) !== JSON.stringify(expected)) {
        return `${slug} lists ${JSON.stringify(listed[slug])}, expected ${JSON.stringify(expected)}`;
      }
    }
    return null;
  },
);

for (const { slug } of productions) {
  onPage(`/repertoar/${slug}/`,
    'the production page lists its upcoming dates',
    `JSON.stringify([...document.querySelectorAll('.playdates__date')].map((a) => a.dataset.date))`,
    (raw) => {
      const expected = expectedPlaydates(slug);
      return raw === JSON.stringify(expected) ? null : `listed ${raw}, expected ${JSON.stringify(expected)}`;
    },
  );
}

// "Mohlo by byt u repertoáru u inscenace malý plakát ?" (2026-12-10). Small,
// whole and beside the text, on the listing and on every production page. The
// sizes are read off the layout, so a poster that has not loaded yet counts.
const SMALL_POSTERS = `JSON.stringify([...document.querySelectorAll('.poster-beside')].map((block) => {
  const img = block.querySelector('.poster-beside__poster img');
  const text = block.querySelector('.poster-beside__text > *');
  if (!img) return { slug: block.closest('[data-slug]')?.dataset.slug, src: null };
  const box = img.getBoundingClientRect();
  const frame = parseFloat(getComputedStyle(img).borderTopWidth);
  const range = document.createRange();
  range.selectNodeContents(text);
  const firstLine = range.getClientRects()[0];
  return {
    slug: block.closest('[data-slug]')?.dataset.slug,
    href: img.closest('a')?.getAttribute('href') ?? null,
    src: img.getAttribute('src'),
    alt: img.alt,
    frame,
    share: box.width / innerWidth,
    shape: (box.width - 2 * frame) / (box.height - 2 * frame),
    beside: firstLine.left >= box.right && firstLine.top < box.top + box.height / 2,
  };
}))`;

function smallPosterProblem(shown, production) {
  const { slug, poster } = production;
  if (!shown) return `${slug} has no poster block`;
  if (shown.src !== (poster?.src ?? null)) return `${slug} shows ${shown.src}, its file says ${poster?.src}`;
  if (!poster) return null;
  if (shown.alt !== poster.alt) return `${slug}: the alt text is not the one in its file`;
  if (Math.abs(shown.shape - poster.width / poster.height) > 0.02) return `${slug}: the poster is cropped or stretched (${shown.shape.toFixed(3)})`;
  // 3px is the frame she kept on the homepage cards; the bold one she sent back.
  if (shown.frame > 3) return `${slug}: the frame is ${shown.frame}px, at most 3px`;
  if (shown.share > 0.4) return `${slug}: the poster takes ${Math.round(shown.share * 100)} % of the screen, which is not small`;
  if (!shown.beside) return `${slug}: the text must start beside the poster, or the dates are pushed down by its whole height`;
  return null;
}

onPage('/repertoar/',
  'every production has its small poster, whole, beside the text and linked to its page',
  SMALL_POSTERS,
  (raw) => {
    const shown = JSON.parse(raw);
    for (const production of productions) {
      const block = shown.find((entry) => entry.slug === production.slug);
      const problem = smallPosterProblem(block, production);
      if (problem) return problem;
      if (production.poster && block.href !== `/repertoar/${production.slug}/`) return `${production.slug}: the poster links to ${block.href}`;
    }
    return null;
  },
);

for (const production of productions) {
  onPage(`/repertoar/${production.slug}/`,
    'the production page has its small poster, whole and beside the text',
    SMALL_POSTERS,
    (raw) => {
      const shown = JSON.parse(raw);
      if (shown.length !== 1) return `${shown.length} poster blocks, expected 1`;
      return smallPosterProblem(shown[0], production);
    },
  );
}

onPage('/repertoar/rychle-sipy-a-zahada-klubovny/',
  'šípy page: verbatim quotes, score, alternation, credits, gallery',
  `JSON.stringify({
    quotes: [...document.querySelectorAll('.press blockquote p')].map((p) => p.textContent.trim()),
    footers: [...document.querySelectorAll('.press blockquote footer')].map((f) => f.textContent.trim()),
    score: document.querySelector('.press__score')?.textContent.trim(),
    castText: document.querySelector('.cast')?.textContent.replace(/\\s+/g, ' ').trim(),
    castLinks: [...document.querySelectorAll('.cast a')].map((a) => a.getAttribute('href')),
    foglar: document.body.textContent.includes('na motivy knih Jaroslava Foglara'),
    premiere: document.body.textContent.includes('30. 1. 2026'),
    credits: [...document.querySelectorAll('.credits dt')].map((dt) => dt.textContent.trim()),
    creditsText: document.querySelector('.credits')?.textContent.replace(/\\s+/g, ' ').trim(),
    blurb: document.body.textContent.includes('v nové verzi'),
    blurbOldSlip: document.body.textContent.includes('v nové size'),
    photos: document.querySelectorAll('.gallery img').length,
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (r.quotes.length !== 2) return `expected 2 quotes, got ${r.quotes.length}`;
    // Quotations from real named people are verbatim and case-exact.
    if (!r.quotes[1].startsWith('ÚŽASNÝ!')) return "Mariematenova's ÚŽASNÝ! must stay in capitals";
    if (!r.quotes[1].includes('určitě doporučuji')) return 'quote text altered';
    if (!r.footers[0].includes('Hessy') || !r.footers[0].includes('90 %')) return `first quote footer was ${JSON.stringify(r.footers[0])}`;
    if (r.score !== '87 %') return `score was ${JSON.stringify(r.score)}`;
    if (!r.castText.includes('Maxmilián Kocek / Matouš Vyšata')) return 'alternation must render as "Maxmilián Kocek / Matouš Vyšata"';
    // Ondřej Kapusta joined the cast at her request, 2026-08-31.
    if (r.castLinks.length !== 7) return `expected 7 cast links, got ${r.castLinks.length}`;
    if (!r.castLinks.includes('/soubor/ondrej-kapusta/')) return 'Ondřej Kapusta is missing from the cast';
    if (!r.castLinks.includes('/soubor/maxmilian-kocek/')) return 'cast links do not point at person pages';
    // Her labels and her numbers, not the ones we invented or took elsewhere.
    if (!r.credits.includes('Hlas ze záznamu')) return `credit labels are ${JSON.stringify(r.credits)} — she asked for "hlas ze záznamu", not "Archivní nahrávky"`;
    if (r.credits.includes('Archivní nahrávky')) return '"Archivní nahrávky" is the label she replaced';
    if (!r.credits.includes('Světla')) return 'the lights credit for Marek Cimbál is missing';
    // Minutes, not hours: her 2026-09-02 instruction reverses the 2026-08-31
    // one that asked for "hodinu" here.
    if (!r.creditsText.includes('60 min')) return 'running time must read "60 min" — her correction, 2026-09-02';
    if (r.creditsText.includes('hodina')) return 'the running time is still written in hours';
    if (!r.creditsText.includes('0+')) return 'age must read 0+ — her correction, 2026-08-31';
    if (!r.foglar) return 'Foglar credit line missing';
    if (!r.premiere) return 'premiere date missing';
    if (!r.blurb) return 'blurb (with the corrected "v nové verzi") missing from the production page';
    if (r.blurbOldSlip) return "'v nové size' is back on the production page — corrected 2026-09-09";
    // The photographer's set, 2026-11-20, replacing the three grey panels.
    if (r.photos !== 7) return `expected 7 gallery photos, got ${r.photos}`;
    return null;
  },
);

onPage('/repertoar/hra-lasky-a-nahody/',
  'hra page: badge only, zero quotes, Aliska in cast, gallery',
  `JSON.stringify({
    quotes: document.querySelectorAll('.press blockquote').length,
    score: document.querySelector('.press__score')?.textContent.trim(),
    aliska: [...document.querySelectorAll('.cast a')].some((a) => a.getAttribute('href') === '/soubor/aliska/'),
    photos: document.querySelectorAll('.gallery img').length,
    idivadlo: Boolean(document.querySelector('a[href*="i-divadlo.cz/divadlo/kolekce-parchant/hra-lasky-a-nahody"]')),
    heading: document.querySelector('h1')?.textContent.replace(/\\s+/g, ' ').trim(),
    headingSplit: Boolean(document.querySelector('h1 .production-title__rest')),
    creditsText: document.querySelector('.credits')?.textContent.replace(/\\s+/g, ' ').trim(),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (r.quotes !== 0) return 'Hra lásky has no review text, so it must show no quote';
    if (r.score !== '90 %') return `score was ${JSON.stringify(r.score)}`;
    if (!r.aliska) return 'Aliska missing from cast links';
    // Zero until 2026-11-20, when the photographer's set arrived already
    // sorted by production - before that nothing was identifiably this show.
    if (r.photos !== 7) return `expected 7 gallery photos, got ${r.photos}`;
    if (!r.idivadlo) return 'i-divadlo source link missing';
    if (r.heading !== 'Hra lásky a náhody') return `heading was ${JSON.stringify(r.heading)}`;
    if (r.headingSplit) return 'the whole title is the heading — it must not be split into two sizes';
    if (!r.creditsText.includes('12+')) return 'age must read 12+ — her correction, 2026-08-31';
    if (!r.creditsText.includes('Světla')) return 'the lights credit for Marek Cimbál is missing';
    // She has not given a running time for this one; inventing one would be
    // worse than the gap. QA.md asks her.
    // She gave it 2026-09-02 ("u hry lásky a náhody dát stopáž 80 min"), so
    // the row that had to stay absent is now required, and in minutes.
    if (!r.creditsText.includes('80 min')) return 'Hra lásky must show the 80 min running time she gave 2026-09-02';
    return null;
  },
);

onPage('/repertoar/cervanky/',
  'červánky page: her short blurb, the long annotation, the two credits she added',
  `JSON.stringify({
    blurb: document.querySelector('.production__blurb')?.textContent.trim(),
    annotation: document.querySelector('.production__annotation')?.textContent.trim(),
    castText: document.querySelector('.cast')?.textContent.replace(/\\s+/g, ' ').trim(),
    creditsText: document.querySelector('.credits')?.textContent.replace(/\\s+/g, ' ').trim(),
    links: [...document.querySelectorAll('.credits a')].map((a) => a.textContent.trim()),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (r.blurb !== 'Autorská inscenace o třech mladých mužích, kteří čekají na okamžik, o kterém se bojí mluvit.') return `blurb was ${JSON.stringify(r.blurb)}`;
    if (!r.annotation?.startsWith('Tři mladí muži čekají na okamžik')) return 'the long annotation is missing';
    if (!r.castText?.includes('Ondřej Stupka / Šimon Novák')) return `cast was ${JSON.stringify(r.castText)} — Šimon Novák alternates with Ondřej Stupka`;
    if (!/Kostýmy\s*Agáta Zachová/.test(r.creditsText)) return 'the costumes credit for Agáta Zachová is missing';
    if (!r.creditsText.includes('60 min') || !r.creditsText.includes('15+')) return 'the running time or the age is missing';
    if (r.links.includes('Šimon Novák')) return 'Šimon Novák has no page here, so the name cannot be a link';
    if (!r.links.includes('Agáta Zachová')) return 'Agáta Zachová has a page, so her costumes credit must link to it';
    return null;
  },
);

onPage('/repertoar/tonikova-cesta/',
  'tonikova cesta page: the blurb, her annotation in two paragraphs, cast, credits and age, no invented running time',
  `JSON.stringify({
    heading: document.querySelector('h1')?.textContent.trim(),
    blurb: document.querySelector('.production__blurb')?.textContent.trim() ?? null,
    paragraphs: [...document.querySelectorAll('.production__annotation p')].map((p) => p.textContent.trim()),
    castText: document.querySelector('.cast')?.textContent.replace(/\\s+/g, ' ').trim(),
    rows: [...document.querySelectorAll('.credits dt')].map((dt) => dt.textContent.trim() + ': ' + dt.nextElementSibling.textContent.replace(/\\s+/g, ' ').trim()),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (r.heading !== 'Toníkova cesta') return `heading was ${JSON.stringify(r.heading)}`;
    if (r.paragraphs.length !== 2 || !r.paragraphs[0].startsWith('Prázdniny u babičky se pro Tondu') || !r.paragraphs[1].endsWith('není náhodou…')) {
      return `the annotation was ${JSON.stringify(r.paragraphs)}`;
    }
    const cast = 'Prokop Zach, Zuzana Matušková, Matouš Vyšata, Agáta Zachová, Ondřej Stupka';
    if (r.castText !== cast) return `cast was ${JSON.stringify(r.castText)}`;
    const expected = [
      'Napsali: Prokop Zach, Zuzana Matušková', 'Režie: Prokop Zach', 'Hudba: Marek Cimbál', 'Světla: Marek Cimbál',
      `Hrají: ${cast}`, 'Přístupnost: 3+', 'Premiéra: 13. 11. 2026',
    ];
    // No running time: she has not given one, and the exact list is what stops
    // one being made up. The age came on 2026-12-10, "vhodné pro děti od 3 let".
    if (JSON.stringify(r.rows) !== JSON.stringify(expected)) return `credits were ${JSON.stringify(r.rows)}`;
    // Written here from her annotation at the developer's request (2026-12-10).
    if (!r.blurb?.startsWith('Autorská pohádka pro rodiny s dětmi.')) return `blurb was ${JSON.stringify(r.blurb)}`;
    return null;
  },
);

onPage('/o-nas/',
  'the group photographs are on the page about the company',
  `JSON.stringify({
    srcs: [...document.querySelectorAll('.group-photos img')].map((img) => img.getAttribute('src')),
    lazy: [...document.querySelectorAll('.group-photos img')].every((img) => img.loading === 'lazy'),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    const expected = groupPhotos.map((photo) => photo.src);
    if (JSON.stringify(r.srcs) !== JSON.stringify(expected)) return `group photographs were ${JSON.stringify(r.srcs)}`;
    return r.lazy ? null : 'the group photographs sit below the text and must load lazily';
  },
);

onPage('/soubor/',
  'nothing promises more portraits',
  `document.body.textContent.includes('portréty připravujeme')`,
  // Maxmilián Kocek and Šimon Lorko keep the drawing for good (2026-12-10).
  (promised) => (promised ? 'the page still promises the missing portraits, and none are coming' : null),
);

onPage('/soubor/',
  'her roster, in her order, split into soubor and hosté, two columns on a phone, no frames',
  `JSON.stringify({
    headings: [...document.querySelectorAll('.ensemble__heading')].map((h) => h.textContent.trim()),
    groups: [...document.querySelectorAll('.ensemble')].map((list) => ({
      columns: getComputedStyle(list).gridTemplateColumns.split(' ').length,
      people: [...list.querySelectorAll('.ensemble__link')].map((link) => ({
        href: link.getAttribute('href'),
        name: link.querySelector('.ensemble__name')?.textContent.trim(),
        role: link.querySelector('.ensemble__role')?.textContent.trim(),
        portrait: Boolean(link.querySelector('.ensemble__portrait')),
        // "!nedělat rámečky!" - the instruction is about this page, and only
        // this page. A border creeping back in has to fail here.
        framed: getComputedStyle(link).borderTopWidth !== '0px'
          || getComputedStyle(link.parentElement).borderTopWidth !== '0px',
      })),
    })),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (JSON.stringify(r.headings) !== JSON.stringify(['Soubor', 'Hosté'])) {
      return `group headings were ${JSON.stringify(r.headings)} — she asked for the two lists kept apart`;
    }
    if (r.groups.length !== 2) return `expected two lists, got ${r.groups.length}`;
    for (const group of r.groups) {
      if (group.columns !== 2) return `a list renders ${group.columns} columns on a phone — she asked for exactly two`;
      const framed = group.people.filter((person) => person.framed);
      if (framed.length) return `framed: ${framed.map((p) => p.name).join(', ')} — "!nedělat rámečky!"`;
      const noPortrait = group.people.filter((person) => !person.portrait);
      if (noPortrait.length) return `no portrait slot for ${noPortrait.map((p) => p.name).join(', ')}`;
    }

    // Her list, in her numbering, with her own role wording.
    const soubor = r.groups[0].people;
    const hoste = r.groups[1].people;
    const expectedSoubor = [
      'Prokop Zach', 'Ondřej Stupka', 'Zuzana Matušková', 'Marek Cimbál',
      'Šimon Fikar', 'Jiří Dlouhý', 'Matouš Vyšata', 'Maximilián Dolanský',
    ];
    if (JSON.stringify(soubor.map((p) => p.name)) !== JSON.stringify(expectedSoubor)) {
      return `soubor is ${JSON.stringify(soubor.map((p) => p.name))} — her order, her list`;
    }
    for (const name of ['Mikuláš Polák', 'Ondřej Kapusta', 'Roman Zach', 'Tomáš Turek']) {
      if (!hoste.some((person) => person.name === name)) return `${name} is missing from hosté`;
    }
    if (soubor[0].role !== 'umělecký šéf divadla, režisér, scénograf, herec') {
      return `Prokop Zach's function reads ${JSON.stringify(soubor[0].role)} — her wording, verbatim`;
    }
    if (!soubor[3].role.includes('osvětlovač')) return "Marek Cimbál's lights are missing from his function";
    const links = [...soubor, ...hoste].map((person) => person.href);
    if (links.length !== 16) return `expected 16 people, got ${links.length}`;
    const last = hoste.at(-1);
    if (last.name !== 'Agáta Zachová' || last.role !== 'herečka, kostýmní výtvarnice') {
      return `the last guest is ${last.name}, ${last.role} — expected Agáta Zachová, herečka, kostýmní výtvarnice`;
    }
    if (new Set(links).size !== links.length) return 'somebody is listed twice';
    return null;
  },
);

// Every portrait, on the page of the person it was assigned to and nobody
// else's. The names came from the developer against a numbered contact sheet
// (2026-12-10); a face under the wrong name is the error to catch here.
const people = JSON.parse(readFileSync(new URL('../src/content/people.json', import.meta.url), 'utf8'));
for (const person of people) {
  const expected = [person.portrait, ...(person.morePhotos ?? [])].filter(Boolean).map((photo) => photo.src);
  onPage(`/soubor/${person.id}/`,
    'shows this person\'s photos, main one first',
    `JSON.stringify([...document.querySelectorAll('.person__photos img')].map((img) => img.getAttribute('src')))`,
    (raw) => {
      if (raw !== JSON.stringify(expected)) return `photos were ${raw}, expected ${JSON.stringify(expected)}`;
      const foreign = expected.filter((src) => !src.startsWith(`/assets/portraits/${person.id}`));
      return foreign.length ? `not named after ${person.id}: ${foreign.join(', ')}` : null;
    },
  );
}

onPage('/soubor/prokop-zach/',
  'person page cross-links to every production they are in',
  `JSON.stringify([...document.querySelectorAll('.person__productions a')]
     .map((a) => a.getAttribute('href')))`,
  (raw) => {
    const links = JSON.parse(raw);
    // Derived: he directs and acts in everything, so the list is every
    // production that names him, not a pair typed out by hand.
    const expected = productions
      .filter((production) => JSON.stringify(production).includes('prokop-zach'))
      .map((production) => `/repertoar/${production.slug}/`);
    const missing = expected.filter((href) => !links.includes(href));
    return missing.length ? `missing: ${missing.join(', ')}` : null;
  },
);

onPage('/soubor/simon-lorko/',
  'creative credits count as involvement, not just cast',
  `JSON.stringify([...document.querySelectorAll('.person__productions a')]
     .map((a) => a.getAttribute('href')))`,
  (raw) => {
    // Šimon Lorko wrote šípy but is in neither cast; if his page shows no
    // productions, credits are not being queried.
    const links = JSON.parse(raw);
    return links.includes('/repertoar/rychle-sipy-a-zahada-klubovny/')
      ? null
      : "Šimon Lorko's page must list Rychlé šípy via his writing credit";
  },
);

onPage('/soubor/agata-zachova/',
  'Agáta Zachová is linked to both productions, one by costumes and one by cast',
  `JSON.stringify([...document.querySelectorAll('.person__productions a')]
     .map((a) => a.getAttribute('href')))`,
  (raw) => {
    const expected = JSON.stringify(['/repertoar/cervanky/', '/repertoar/tonikova-cesta/']);
    return raw === expected ? null : `productions were ${raw}, expected ${expected}`;
  },
);

// She replaced a wrong name in the cast and was written to us only as
// "Aliska", so this page was pinned to that single name while the full one
// was unknown. It is known now, and the other ten people are all billed in
// full, so she is too. QA.md asks her to confirm the spelling.
onPage('/soubor/aliska/',
  'Aliska is billed under her full name, like everyone else on the site',
  `JSON.stringify({
    heading: document.querySelector('h1')?.textContent.trim(),
    hra: [...document.querySelectorAll('.person__productions a')]
      .some((a) => a.getAttribute('href') === '/repertoar/hra-lasky-a-nahody/'),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (r.heading !== 'Alisa Gertsovskaya') return `heading was ${JSON.stringify(r.heading)}`;
    if (!r.hra) return 'Hra lásky missing from her productions';
    return null;
  },
);

onPage('/o-nas/',
  'O Kolekci Parchant carries her text, published as she wrote it',
  `JSON.stringify({
    heading: document.querySelector('.page-heading')?.textContent.trim(),
    placeholder: Boolean(document.querySelector('[data-placeholder]')),
    text: document.querySelector('.prose')?.textContent.replace(/\\s+/g, ' ').trim(),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (r.heading !== 'O Kolekci Parchant') return `heading was ${JSON.stringify(r.heading)}`;
    if (r.placeholder) return 'her text has arrived, so nothing here may still be marked as placeholder';
    // Inverted 2026-09-09. These used to pin her slips in place, because the
    // rule was that we never corrected her words. That rule was reversed on
    // 2026-09-02: spelling, agreement and punctuation are corrected, her voice
    // is not. So the corrected strings are asserted and the slips are asserted
    // absent - a regression back to a slip is now what fails the build.
    for (const phrase of [
      'byl založen mladým hercem Prokopem Zachem v době jeho studií',
      'herce Ondřeje Stupky, se kterým',
      'přidal Max Dolanský, Zuzana Matušková',
      'To se povedlo s pomocí herce',
      'Jiří Dlouhý a další herci, kteří stáli',
      'na půdě punkového prostoru Studia Citadela',
    ]) {
      if (!r.text?.includes(phrase)) return `her wording is altered or missing: ${JSON.stringify(phrase)}`;
    }
    for (const slip of [
      'v dob jeho studií',
      'Stupky se kterým',
      'Max Dolanský Zuzana',
      'Jiří Dlouhý další herci kteří',
      // These two changed a word rather than a form, so they waited for her.
      // She confirmed both on 2026-12-10.
      'To se pomohlo',
      'Jiří Dlouhý, další herci',
    ]) {
      if (r.text?.includes(slip)) return `a corrected slip is back: ${JSON.stringify(slip)}`;
    }
    return null;
  },
);

// The bios are hers, and several of them read as mistakes to anyone who did
// not write them: obecná čeština throughout Prokop's, a sentence that breaks
// off at "ale hlavně!" in Zuzana's, a missing comma in Mikuláš's, en dashes
// that are not hyphens. Correcting any of it without asking is exactly what
// this prevents - QA.md puts the question to her instead. If the verbatim
// rule is reversed (see the backlog item that decides it), these strings get
// swapped for the corrected ones rather than deleted, so a regression back to
// the slip is what fails.
for (const [slug, phrases] of [
  ['prokop-zach', ['s kamarády – ideálně na jevišti', 'je nejlepší s lidma', 'no s těma co tě prostě baví']],
  ['zuzana-matuskova', ['moc horko, ale hlavně!', 'moderuje v rapovým radiu a dabuje']],
  ['aliska', ['tvořit jejich maximálně punkovým stylem']],
  ['mikulas-polak', ['s partou lidí které máš rád']],
  ['ondrej-kapusta', ['exBilly Elliot a milovník filmu a hudby']],
  // Arrived 2026-09-08, shipped 2026-09-09. Her colour is asserted; the two
  // commas and "všechna místa" are the proofreading, and the slips they
  // replaced must not come back.
  ['matous-vysata', ['s účesem na prdelku a se srdcem na dlani', 'všude, kde se dá', 'psy, všechna místa, kde je krásně']],
  // These last two are OURS, not hers, and that is the one thing to remember
  // about them. Roman Zach and Tomáš Turek never sent a text, so on 2026-09-09
  // theirs were written from public sources - ČSFD, cross-checked against
  // Wikipedia, Kinobox, divadlovdlouhe.cz and Czech Radio, because ČSFD itself
  // refuses automated fetches. They are the two best-known names on the site,
  // so a wrong fact here is the one most likely to be spotted; every claim
  // asserted below was confirmed twice. QA 29 tells them so and offers the
  // swap. When a text arrives from either of them it REPLACES this outright,
  // and these phrases go with it - they are pinned so the facts cannot drift,
  // not because the wording is precious.
  ['roman-zach', ['v letech 1995–2004 hrál v Činoherním klubu', 'Anthropoid, Metanol a Svět pod hlavou']],
  ['tomas-turek', ['absolvoval herectví na pražské DAMU', 'od roku 1996 je členem souboru Divadla v Dlouhé']],
]) {
  onPage(`/soubor/${slug}/`,
    'the bio is her wording, character-exact',
    `document.querySelector('.person__bio')?.textContent.replace(/\\s+/g, ' ').trim() ?? ''`,
    (text) => {
      if (!text) return 'the bio she sent is not on the page';
      for (const phrase of phrases) {
        if (!text.includes(phrase)) return `her wording is altered or missing: ${JSON.stringify(phrase)}`;
      }
      return null;
    },
  );
}

onPage('/',
  "the ticket bubble is the only red left, and the mark is not",
  // Inverted 2026-09-12: the mark used to be the red's main job and now takes
  // ink with the rest of the black-and-white redesign ("logo would be black as
  // well"). What is asserted is that it stayed off - a colour put back on the
  // mark is also a colour on its link, and the contrast harness then measures
  // the company name against the red (3.4:1) instead of the ink it is painted
  // in (15.9:1).
  `JSON.stringify({
    mark: getComputedStyle(document.querySelector('.masthead__home svg')).color,
    name: getComputedStyle(document.querySelector('.masthead__home')).color,
    footerMark: getComputedStyle(document.querySelector('.footer svg')).color,
    ticket: (() => {
      const bubble = document.querySelector('.ticket__bubble--tickets');
      if (!bubble) return null;
      const style = getComputedStyle(bubble);
      return {
        background: style.backgroundColor,
        colour: style.color,
        card: getComputedStyle(bubble.closest('.ticket')).backgroundColor,
      };
    })(),
    others: [...document.querySelectorAll('.button, .burger, .ticket, .page-heading')]
      .flatMap((el) => {
        const style = getComputedStyle(el);
        return [style.color, style.backgroundColor, style.borderTopColor];
      }),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    const RED = 'rgb(170, 10, 39)';
    const INK = 'rgb(30, 27, 20)';
    if (r.mark === RED) return 'the mark took the red back, and with it the link, which puts the company name on a 3.4:1 ground';
    if (r.mark !== INK) return `the mark is ${r.mark}, not the ink`;
    if (r.name !== INK) return `the company name is ${r.name}, not the ink`;
    if (r.footerMark === RED) return 'the footer mark is red, which is 1.6:1 on the band and cannot be seen';
    // The one deliberate exception, added 2026-09-09. White on this red is
    // 7.5:1, which is what makes the badge legible whatever the card behind it
    // does - so the pair asserted here is the fill and its own text, not the
    // card. The chip's edge against a dark card is carried by its white ring
    // instead, which is a graphic boundary and not this assertion's business.
    if (r.ticket) {
      if (r.ticket.background !== RED) return `the ticket bubble is ${r.ticket.background}, not her red`;
      if (r.ticket.colour !== 'rgb(255, 255, 255)') return `the ticket bubble reads in ${r.ticket.colour}, not white`;
    }
    const strays = r.others.filter((value) => value === RED);
    if (strays.length) return `${strays.length} surface(s) took the red — the ticket bubble is the only thing left that wears it`;
    return null;
  },
);

onPage('/o-prostoru/',
  'venue page carries the address and the trams',
  `JSON.stringify({
    address: document.body.textContent.includes('Klimentská 16'),
    trams: document.body.textContent.includes('Dlouhá třída'),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (!r.address) return 'address missing';
    if (!r.trams) return 'tram stop missing';
    return null;
  },
);

onPage('/fotky/',
  'gallery: each production\'s own photos under its own title, one animation hook',
  `JSON.stringify({
    groups: [...document.querySelectorAll('.fotky__group')].map((group) => ({
      href: group.querySelector('.fotky__title a')?.getAttribute('href'),
      srcs: [...group.querySelectorAll('.gallery__item img')].map((img) => img.getAttribute('src')),
    })),
    animateHooks: document.querySelectorAll('[data-animate]').length,
    photos: document.querySelectorAll('.gallery__item img').length,
    altsDistinct: new Set([...document.querySelectorAll('.gallery__item img')].map((img) => img.alt)).size,
  })`,
  (raw) => {
    const g = JSON.parse(raw);
    // Derived from the production files: a photo may only appear under the
    // production whose file lists it, which is the attribution rule.
    const expected = productions
      .filter((production) => production.photos.length > 0)
      .map((production) => ({
        href: `/repertoar/${production.slug}/`,
        srcs: production.photos.map((photo) => photo.src),
      }));
    if (JSON.stringify(g.groups) !== JSON.stringify(expected)) {
      return `groups were ${JSON.stringify(g.groups)} — each photo must sit under the production whose file lists it`;
    }
    if (g.animateHooks !== 1) return `expected exactly one data-animate hook, got ${g.animateHooks}`;
    if (g.altsDistinct !== g.photos) return 'alt texts must describe each photo, not repeat one another';
    return null;
  },
);

onPage('/404.html',
  '404 page says so and links home',
  `JSON.stringify({
    saysNotFound: document.body.textContent.includes('Stránka nenalezena'),
    homeLink: Boolean(document.querySelector('main a[href="/"]')),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    if (!r.saysNotFound) return 'no not-found message';
    if (!r.homeLink) return 'no link home';
    return null;
  },
);

// --- The photo browser (DEV-16): what it holds, read from the built page.
// How it behaves under a finger and a keyboard is checked further down, in
// its own visits, because that needs real input.

onPage('/soubor/',
  'photo browser: every portrait opens its own card, whose back links to their page',
  `JSON.stringify({
    openers: [...document.querySelectorAll('.ensemble__link')].map((link) => ({
      href: link.getAttribute('href'),
      opens: link.dataset.browserOpen,
    })),
    slides: [...document.querySelectorAll('[data-browser] .browser__slide')].map((slide) => ({
      key: slide.dataset.key,
      photos: [...slide.querySelectorAll('[data-photo]')].map((img) => img.getAttribute('src')),
      drawn: Boolean(slide.querySelector('svg')),
      back: slide.querySelector('.deck__face--back a')?.getAttribute('href'),
      bio: slide.querySelector('.browser__bio')?.textContent.trim() || null,
      turns: slide.querySelectorAll('.deck__face [data-flip]').length,
    })),
    ids: [...document.querySelectorAll('[id]')].map((element) => element.id),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    // Page order: the soubor in her numbering, then the guests.
    const ordered = ['soubor', 'host'].flatMap((group) => people
      .filter((person) => person.group === group)
      .sort((a, b) => a.order - b.order));
    const wrongOpener = r.openers.find((opener) => opener.href !== `/soubor/${opener.opens}/`);
    if (wrongOpener) return `a portrait links to ${wrongOpener.href} but opens ${wrongOpener.opens}`;
    const keys = r.slides.map((slide) => slide.key);
    const expectedKeys = ordered.map((person) => person.id);
    if (JSON.stringify(keys) !== JSON.stringify(expectedKeys)) return `the browser runs ${keys.join(', ')}, expected ${expectedKeys.join(', ')}`;
    for (const [index, slide] of r.slides.entries()) {
      const person = ordered[index];
      const photos = [person.portrait, ...(person.morePhotos ?? [])].filter(Boolean).map((photo) => photo.src);
      if (JSON.stringify(slide.photos) !== JSON.stringify(photos)) return `${person.id}'s card shows ${slide.photos.join(', ') || 'no photos'}, expected ${photos.join(', ') || 'the drawing'}`;
      if (!photos.length && !slide.drawn) return `${person.id} has no photo and no drawing either`;
      if (slide.back !== `/soubor/${person.id}/`) return `${person.id}'s card links to ${slide.back}, not to their own page`;
      if (slide.bio !== (shortBio(person.bio) ?? null)) return `${person.id}'s card says ${JSON.stringify(slide.bio)}, expected the short bio`;
      if (slide.turns !== 2) return `${person.id}'s card has ${slide.turns} turn buttons, expected one on each face`;
    }
    const duplicated = r.ids.filter((id, index) => r.ids.indexOf(id) !== index);
    if (duplicated.length) return `duplicate ids: ${[...new Set(duplicated)].join(', ')}`;
    return null;
  },
);

onPage('/fotky/',
  'photo browser: one slide per production, every thumbnail opens its own photo',
  `JSON.stringify({
    thumbnails: [...document.querySelectorAll('.gallery__item')].map((link) => ({
      src: link.querySelector('img').getAttribute('src'),
      href: link.getAttribute('href'),
      opens: link.dataset.browserOpen,
      photo: Number(link.dataset.browserPhoto),
    })),
    slides: [...document.querySelectorAll('[data-browser] .browser__slide')].map((slide) => ({
      key: slide.dataset.key,
      photos: [...slide.querySelectorAll('[data-photo]')].map((img) => img.getAttribute('src')),
      caption: slide.querySelector('figcaption')?.textContent.trim(),
      turns: slide.querySelectorAll('[data-flip]').length,
    })),
  })`,
  (raw) => {
    const r = JSON.parse(raw);
    const shown = productions.filter((production) => production.photos.length > 0);
    const keys = r.slides.map((slide) => slide.key);
    if (JSON.stringify(keys) !== JSON.stringify(shown.map((production) => production.slug))) return `the browser runs ${keys.join(', ')}`;
    for (const [index, slide] of r.slides.entries()) {
      const production = shown[index];
      if (JSON.stringify(slide.photos) !== JSON.stringify(production.photos.map((photo) => photo.src))) return `${production.slug}'s slide does not hold its own photos in order`;
      if (!slide.caption) return `${production.slug}'s slide has no caption`;
      if (slide.turns) return `${production.slug}'s slide turns over, and a photograph has nothing on its back`;
    }
    for (const thumbnail of r.thumbnails) {
      const slide = r.slides.find((entry) => entry.key === thumbnail.opens);
      if (!slide || slide.photos[thumbnail.photo] !== thumbnail.src) return `the thumbnail of ${thumbnail.src} opens a different photo`;
      if (thumbnail.href !== thumbnail.src) return `the thumbnail of ${thumbnail.src} links to ${thumbnail.href} without script`;
    }
    return null;
  },
);

// Generic from here on: declared image intrinsics must match the real files.
// The scroll page shipped with all four images declaring wrong dimensions;
// this makes that class of error fail loudly on every page.
generic(
  'declared image dimensions match the files',
  `JSON.stringify([...document.querySelectorAll('img')]
     .filter((img) => img.complete)
     .map((img) => ({
       src: img.getAttribute('src'),
       attr: img.getAttribute('width') + 'x' + img.getAttribute('height'),
       real: img.naturalWidth + 'x' + img.naturalHeight,
       // With srcset and a w descriptor, naturalWidth is the chosen file
       // scaled to the layout width, not the file's own pixels. Only the
       // shape can be compared there - which is what the declared size is
       // for anyway: reserving the right box before the file arrives.
       responsive: img.hasAttribute('srcset'),
     })))`,
  (raw) => {
    const images = JSON.parse(raw);
    const ratio = (size) => { const [w, h] = size.split('x').map(Number); return w / h; };
    const wrong = images.filter((img) => (img.responsive
      ? Math.abs(ratio(img.attr) - ratio(img.real)) > 0.01
      : img.attr !== img.real));
    return wrong.length
      ? wrong.map((img) => `${img.src} declares ${img.attr}, file is ${img.real}`).join('; ')
      : null;
  },
);

// --- 4. Run everything at both widths, one browser per width.
const widths = [320, 390];
const failures = [];

const server = staticServer(DIST);
await new Promise((resolve) => server.listen(PORT, resolve));

try {
  for (const width of widths) {
    await withBrowser(async (visit) => {
      for (const route of EXPECTED_ROUTES) {
        const url = `http://127.0.0.1:${PORT}${route}`;
        const pageChecks = [...GENERIC_CHECKS, ...(PAGE_CHECKS[route] ?? [])];
        await visit(url, { width, height: 844 }, async (evaluate) => {
          for (const { name, expression, verify } of pageChecks) {
            let problem;
            try {
              problem = verify(await evaluate(expression));
            } catch (error) {
              problem = error.message;
            }
            const label = `[${width}px ${route}] ${name}`;
            console.log(`${problem ? 'FAIL' : 'pass'}  ${label}${problem ? ` — ${problem}` : ''}`);
            if (problem) failures.push(label);
          }
        });
      }
    });
  }

  // The dark pass: every route again, with dark already chosen.
  for (const width of widths) {
    await withBrowser(async (visit) => {
      for (const route of EXPECTED_ROUTES) {
        const url = `http://127.0.0.1:${PORT}${route}`;
        const pageChecks = [...DARK_CHECKS, ...(DARK_PAGE_CHECKS[route] ?? [])];
        await visit(url, { width, height: 844, theme: 'dark' }, async (evaluate) => {
          for (const { name, expression, verify } of pageChecks) {
            let problem;
            try {
              problem = verify(await evaluate(expression));
            } catch (error) {
              problem = error.message;
            }
            const label = `[${width}px ${route}] ${name}`;
            console.log(`${problem ? 'FAIL' : 'pass'}  ${label}${problem ? ` — ${problem}` : ''}`);
            if (problem) failures.push(label);
          }
        });
      }
    });
  }

  // The switch where storage is refused (Safari private mode throws on
  // localStorage): the page still loads, light and without an error, and the
  // switch still turns this page dark - it just cannot remember it.
  await withBrowser(async (visit) => {
    await visit(`http://127.0.0.1:${PORT}/`, { width: 390, height: 844 }, async (evaluate, screenshot, cdp) => {
      const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', {
        source: `window.__errors = [];
          addEventListener('error', (event) => window.__errors.push(event.message));
          Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });`,
      });
      const loaded = new Promise((resolve) => setTimeout(resolve, 1500));
      await cdp('Page.reload');
      await loaded;
      await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
      const result = await evaluate(`(async () => {
        const before = document.documentElement.dataset.theme ?? null;
        document.querySelector('.theme-toggle')?.click();
        await new Promise((resolve) => setTimeout(resolve, 700));
        return JSON.stringify({ before, after: document.documentElement.dataset.theme ?? null, errors: window.__errors });
      })()`);
      const { before, after, errors } = JSON.parse(result);
      const problem = before !== null
        ? `the page loaded with theme ${before}`
        : errors.length
          ? `errors: ${errors.join('; ')}`
          : after !== 'dark'
            ? `the switch left the theme at ${after}`
            : null;
      const label = '[storage blocked /] the page loads light and the switch still works';
      console.log(`${problem ? 'FAIL' : 'pass'}  ${label}${problem ? ` — ${problem}` : ''}`);
      if (problem) failures.push(label);
    });
  });

  // Under reduced motion the theme changes at once, with no cross-fade.
  await withBrowser(async (visit) => {
    await visit(`http://127.0.0.1:${PORT}/`, { width: 390, height: 844, reducedMotion: true }, async (evaluate) => {
      const result = await evaluate(`(async () => {
        let transitions = 0;
        if (document.startViewTransition) {
          const original = document.startViewTransition.bind(document);
          document.startViewTransition = (...args) => { transitions += 1; return original(...args); };
        }
        document.querySelector('.theme-toggle')?.click();
        await new Promise((resolve) => setTimeout(resolve, 100));
        return JSON.stringify({ transitions, theme: document.documentElement.dataset.theme ?? null });
      })()`);
      const { transitions, theme } = JSON.parse(result);
      const problem = theme !== 'dark'
        ? `the switch left the theme at ${theme}`
        : transitions
          ? 'the switch cross-faded under reduced motion'
          : null;
      const label = '[reduced-motion /] the theme switches at once';
      console.log(`${problem ? 'FAIL' : 'pass'}  ${label}${problem ? ` — ${problem}` : ''}`);
      if (problem) failures.push(label);
    });
  });

  // The condense transition must be suppressed under prefers-reduced-motion:
  // it snaps instead of animating. Separate visit: media emulation is per-navigation, so this cannot
  // ride inside the main loop. Runs while the static server is still up, so it
  // lives inside this try before the finally below closes it.
  await withBrowser(async (visit) => {
    await visit(`http://127.0.0.1:${PORT}/`, { width: 390, height: 844, reducedMotion: true }, async (evaluate) => {
      const duration = await evaluate(
        `getComputedStyle(document.querySelector('.masthead__home svg')).transitionDuration`,
      );
      const problem = /^0s(, 0s)*$/.test(duration) ? null : `transition-duration is ${duration} under reduced motion`;
      console.log(`${problem ? 'FAIL' : 'pass'}  [reduced-motion /] condense snaps${problem ? ` — ${problem}` : ''}`);
      if (problem) failures.push('reduced motion');

      // Reduced motion means no animation, not no feature. The scroll-driven
      // condense is cancelled along with every other animation, so the stepped
      // fallback has to take over - otherwise these readers keep the tall bar
      // over every screen of the site.
      const heights = await evaluate(`(async () => {
        const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
        const masthead = document.querySelector('.masthead');
        document.body.style.minHeight = '300vh';
        window.scrollTo(0, 0);
        await settle();
        const expanded = +masthead.getBoundingClientRect().height.toFixed(1);
        window.scrollTo(0, 600);
        await settle();
        const scrolled = +masthead.getBoundingClientRect().height.toFixed(1);
        window.scrollTo(0, 0);
        document.body.style.minHeight = '';
        return { expanded, scrolled };
      })()`);
      const stuck = heights.scrolled < heights.expanded
        ? null
        : `bar is still ${heights.scrolled}px after scrolling, same as the expanded ${heights.expanded}px`;
      console.log(`${stuck ? 'FAIL' : 'pass'}  [reduced-motion /] masthead still condenses${stuck ? ` — ${stuck}` : ''}`);
      if (stuck) failures.push('reduced motion condense');

      // The hero must not turn by itself here, photographs included, and when
      // it is turned by hand the new photograph appears instead of fading in.
      const hero = await evaluate(`(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const images = [...document.querySelectorAll('.hero__photo img')];
        const on = () => images.findIndex((img) => img.hasAttribute('data-on'));
        const start = on();
        await wait(7000);
        const untouched = on();
        document.querySelectorAll('.hero__dot')[1].click();
        for (let attempt = 0; attempt < 60 && on() === untouched; attempt += 1) await wait(50);
        return {
          start, untouched, turned: on(),
          durations: images.map((img) => getComputedStyle(img).transitionDuration),
        };
      })()`);
      const moving = hero.untouched !== hero.start
        ? 'the hero photograph changed by itself'
        : hero.turned === hero.untouched
          ? 'turning the reel by hand did not change the photograph'
          : hero.durations.some((duration) => duration !== '0s')
            ? `the photographs still fade (${hero.durations.join(', ')})`
            : null;
      console.log(`${moving ? 'FAIL' : 'pass'}  [reduced-motion /] hero photographs change only by hand, without a fade${moving ? ` — ${moving}` : ''}`);
      if (moving) failures.push('reduced motion hero photographs');
    });
  });

  // Arriving softly (global.css): pages cross-fade between each other, and a
  // photograph stays hidden until it has loaded, then fades in. Under reduced
  // motion the page fade is off, and the photographs simply appear.
  const viewTransitionNavigation = `(() => {
    const found = [];
    const walk = (rules) => {
      for (const rule of rules) {
        if (rule.constructor.name === 'CSSViewTransitionRule') found.push(rule.navigation);
        else if (rule.cssRules && (!rule.media || matchMedia(rule.media.mediaText).matches)) walk(rule.cssRules);
      }
    };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return found.at(-1) ?? null;
  })()`;
  const photographState = `(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const images = [...document.querySelectorAll('main img')];
    for (let attempt = 0; attempt < 60 && images.some((img) => img.complete && !img.hasAttribute('data-loaded')); attempt += 1) await wait(50);
    await wait(700);
    const own = (img) => img.closest('.hero__photo, .browser__stack');
    return {
      flagged: document.documentElement.hasAttribute('data-img-fade'),
      unmarked: images.filter((img) => img.complete && !img.hasAttribute('data-loaded')).length,
      hiddenLoaded: images.filter((img) => img.complete && !own(img) && getComputedStyle(img).opacity !== '1').length,
      visibleUnloaded: images.filter((img) => !img.complete && getComputedStyle(img).opacity !== '0').length,
      unloaded: images.filter((img) => !img.complete).length,
      duration: images.find((img) => !own(img)) ? getComputedStyle(images.find((img) => !own(img))).transitionDuration : null,
    };
  })()`;
  await withBrowser(async (visit) => {
    for (const reducedMotion of [false, true]) {
      const tag = reducedMotion ? 'reduced-motion /fotky/' : '390px /fotky/';
      await visit(`http://127.0.0.1:${PORT}/fotky/`, { width: 390, height: 844, reducedMotion }, async (evaluate) => {
        const navigation = await evaluate(viewTransitionNavigation);
        const expected = reducedMotion ? 'none' : 'auto';
        const fadeProblem = navigation === expected ? null : `@view-transition navigation is ${navigation}, expected ${expected}`;
        console.log(`${fadeProblem ? 'FAIL' : 'pass'}  [${tag}] pages ${reducedMotion ? 'cut' : 'cross-fade'} between each other${fadeProblem ? ` — ${fadeProblem}` : ''}`);
        if (fadeProblem) failures.push(`[${tag}] page fade`);

        const blocks = await evaluate(`[...document.querySelectorAll('main > section > .page__inner > *')]
          .map((block) => { const style = getComputedStyle(block); return { name: style.animationName, delay: parseFloat(style.animationDelay) }; })`);
        const delays = blocks.map((block) => block.delay);
        const riseProblem = blocks.length < 2 ? `only ${blocks.length} block(s) to arrive`
          : reducedMotion ? (blocks.some((block) => block.name !== 'none') ? 'blocks still animate under reduced motion' : null)
            : blocks.some((block) => block.name !== 'arrive') ? `blocks animate with ${blocks.map((block) => block.name).join(', ')}`
              : delays.some((delay, index) => index > 0 && delay <= delays[index - 1]) ? `the blocks do not arrive one after another (delays ${delays.join(', ')}s)` : null;
        console.log(`${riseProblem ? 'FAIL' : 'pass'}  [${tag}] the page's blocks ${reducedMotion ? 'are simply there' : 'rise in one after another'}${riseProblem ? ` — ${riseProblem}` : ''}`);
        if (riseProblem) failures.push(`[${tag}] page blocks arrive`);

        const s = await evaluate(photographState);
        const photoProblem = !s.flagged ? 'the head script did not set data-img-fade'
          : s.unmarked ? `${s.unmarked} loaded photograph(s) never marked as loaded`
            : s.hiddenLoaded ? `${s.hiddenLoaded} loaded photograph(s) still not fully visible`
              : s.visibleUnloaded ? `${s.visibleUnloaded} photograph(s) showing before they have loaded`
                : s.unloaded === 0 ? 'no photograph below the fold was still waiting, so the hold went untested'
                  : reducedMotion && !/^0s(, 0s)*$/.test(s.duration) ? `photographs fade over ${s.duration}`
                    : !reducedMotion && s.duration === '0s' ? 'photographs appear without a fade'
                      : null;
        console.log(`${photoProblem ? 'FAIL' : 'pass'}  [${tag}] photographs wait until loaded, then ${reducedMotion ? 'appear' : 'fade in'}${photoProblem ? ` — ${photoProblem}` : ''}`);
        if (photoProblem) failures.push(`[${tag}] photograph fade`);
      });

      // A block below the first screen waits to be scrolled to, then rises in
      // there: the homepage's card deck used to finish arriving out of sight.
      const homeTag = reducedMotion ? 'reduced-motion /' : '390px /';
      await visit(`http://127.0.0.1:${PORT}/`, { width: 390, height: 844, reducedMotion }, async (evaluate) => {
        const deck = await evaluate(`(async () => {
          const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          const stage = document.querySelector('.deck-stage');
          const before = { marked: stage.hasAttribute('data-below'), opacity: getComputedStyle(stage).opacity };
          const marked = document.querySelectorAll('main [data-below]').length;
          stage.scrollIntoView({ block: 'center' });
          await wait(80);
          const rising = getComputedStyle(stage).animationName;
          await wait(900);
          const after = { marked: stage.hasAttribute('data-below'), opacity: getComputedStyle(stage).opacity };
          window.scrollTo(0, 0);
          return { before, marked, rising, after };
        })()`);
        const deckProblem = reducedMotion
          ? (deck.marked ? `${deck.marked} block(s) held back under reduced motion` : null)
          : !deck.before.marked || deck.before.opacity !== '0' ? `the deck was not waiting below the screen (${JSON.stringify(deck.before)})`
            : deck.rising !== 'arrive' ? `scrolled to, the deck animates with ${deck.rising}`
              : deck.after.marked || deck.after.opacity !== '1' ? `the deck did not arrive (${JSON.stringify(deck.after)})` : null;
        console.log(`${deckProblem ? 'FAIL' : 'pass'}  [${homeTag}] the card deck ${reducedMotion ? 'is there without waiting' : 'rises in when scrolled to'}${deckProblem ? ` — ${deckProblem}` : ''}`);
        if (deckProblem) failures.push(`[${homeTag}] deck arrives on scroll`);
      });
    }
  });

  // The masthead must shrink with the scroll, not flip between two sizes at a
  // threshold. Measured at the midpoint of the condense range: a stepped
  // implementation reads as fully expanded or fully condensed there, a
  // scroll-linked one reads as neither.
  await withBrowser(async (visit) => {
    for (const width of [320, 390]) {
      await visit(`http://127.0.0.1:${PORT}/`, { width, height: 844 }, async (evaluate) => {
        const measured = await evaluate(`(async () => {
          const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
          const masthead = document.querySelector('.masthead');
          document.body.style.minHeight = '300vh';
          const height = async (y) => {
            window.scrollTo(0, y);
            await settle();
            return +masthead.getBoundingClientRect().height.toFixed(1);
          };
          const expanded = await height(0);
          const range = expanded;
          const middle = await height(Math.round(range / 2));
          const condensed = await height(600);
          window.scrollTo(0, 0);
          document.body.style.minHeight = '';
          return {
            expanded,
            middle,
            condensed,
            supported: CSS.supports('animation-timeline', 'scroll()'),
          };
        })()`);
        const { expanded, middle, condensed, supported } = measured;
        const wrong = [];
        if (!supported) wrong.push('browser cannot run scroll-driven animations, so this is unverified');
        if (middle > expanded - 4) wrong.push(`at half the range it is still ${middle}px, barely off the expanded ${expanded}px`);
        if (middle < condensed + 4) wrong.push(`at half the range it is already ${middle}px, essentially the condensed ${condensed}px`);
        const label = `[${width}px /] masthead shrinks with the scroll, not in one step`;
        console.log(`${wrong.length ? 'FAIL' : 'pass'}  ${label}${wrong.length ? ` — ${wrong.join('; ')}` : ''}`);
        if (wrong.length) failures.push(label);
      });
    }
  });

  // Condensed, the button is meant to be bare bars: no border, no fill, and
  // the ink that was its background carried into the bars themselves
  // (2026-08-18: "udelej jen tmave carky bez okraju a pozadi. prenes pozadi
  // velkeho menu do carek na konci cesty"). Its padding has to actually reach
  // the condensed values too - the first cut of the scroll-driven rules sat
  // above the base .burger rule and lost to it on source order, so the button
  // kept full padding around a collapsed label.
  await withBrowser(async (visit) => {
    await visit(`http://127.0.0.1:${PORT}/`, { width: 390, height: 844 }, async (evaluate) => {
      const measured = await evaluate(`(async () => {
        const settle = () => new Promise((resolve) => setTimeout(resolve, 300));
        // Colours are read by painting them, not by parsing them: color-mix
        // computes to color(srgb ...) while plain colours stay rgb(...), and
        // the comparison is about the colour, not the notation.
        const canvas = document.createElement('canvas');
        canvas.width = 1;
        canvas.height = 1;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        const sample = (colour) => {
          context.clearRect(0, 0, 1, 1);
          context.fillStyle = colour;
          context.fillRect(0, 0, 1, 1);
          const data = context.getImageData(0, 0, 1, 1).data;
          return [data[0], data[1], data[2], Math.round(data[3] / 2.55) / 100];
        };
        const burger = document.querySelector('.burger');
        const bars = document.querySelector('.burger__bars');
        document.body.style.minHeight = '300vh';
        const read = async (y) => {
          window.scrollTo(0, y);
          await settle();
          const style = getComputedStyle(burger);
          return {
            background: sample(style.backgroundColor),
            borderWidth: parseFloat(style.borderTopWidth),
            bar: sample(getComputedStyle(bars).getPropertyValue('--bar').trim()),
            padding: parseFloat(style.paddingLeft),
            gap: parseFloat(style.columnGap),
          };
        };
        const top = await read(0);
        const scrolled = await read(600);
        window.scrollTo(0, 0);
        document.body.style.minHeight = '';
        return { top, scrolled };
      })()`);
      const { top, scrolled } = measured;
      const INK = [30, 27, 20];  // --ink, the one dark
      const WHITE = [255, 255, 255];
      const near = (colour, target) => colour
        && colour[3] > 0.99
        && target.every((channel, index) => Math.abs(colour[index] - channel) <= 2);
      const wrong = [];
      if (!near(top.background, INK)) wrong.push(`at the top the button is not ink (${top.background})`);
      if (!near(top.bar, WHITE)) wrong.push(`at the top the bars are not white (${top.bar})`);
      if (scrolled.background?.[3] !== 0) wrong.push(`condensed the button still has a fill (alpha ${scrolled.background?.[3]})`);
      // The button has no rule at either end of the journey now, so the
      // assertion is width rather than a colour fading to transparent: a
      // border-color still computes to something opaque when nothing is
      // drawn, and reading it was how a removed border went on "passing".
      if (top.borderWidth !== 0) wrong.push(`at the top the button has a ${top.borderWidth}px border`);
      if (scrolled.borderWidth !== 0) wrong.push(`condensed the button has a ${scrolled.borderWidth}px border`);
      if (!near(scrolled.bar, INK)) wrong.push(`condensed the bars are not ink (${scrolled.bar})`);
      if (!(scrolled.padding < top.padding)) wrong.push(`padding did not shrink: ${top.padding} -> ${scrolled.padding}`);
      if (scrolled.gap !== 0) wrong.push(`condensed the gap beside the dropped label is still ${scrolled.gap}px`);
      const label = '[/] condensed burger reduces to bare ink bars';
      console.log(`${wrong.length ? 'FAIL' : 'pass'}  ${label}${wrong.length ? ` — ${wrong.join('; ')}` : ''}`);
      if (wrong.length) failures.push(label);
    });
  });

  // Shrinking the masthead must not reflow the page. The bar is out of flow
  // and a constant-height spacer holds its place, so scrolling through the
  // whole condense range must leave the document the same height and every
  // element below exactly where it was. When the bar was in flow this drifted
  // 21.8px and scroll anchoring then dragged the reader off their position.
  await withBrowser(async (visit) => {
    for (const width of [320, 390]) {
      await visit(`http://127.0.0.1:${PORT}/`, { width, height: 844 }, async (evaluate) => {
        const samples = await evaluate(`(async () => {
          const settle = () => new Promise((resolve) => setTimeout(resolve, 250));
          const below = document.querySelector('main').firstElementChild;
          const out = [];
          for (const y of [0, 20, 40, 74, 120, 300, 40, 0]) {
            window.scrollTo(0, y);
            await settle();
            out.push({
              scrollY: Math.round(window.scrollY),
              requested: y,
              documentHeight: document.documentElement.scrollHeight,
              contentTop: +(below.getBoundingClientRect().top + window.scrollY).toFixed(1),
            });
          }
          window.scrollTo(0, 0);
          return out;
        })()`);
        const first = samples[0];
        const wrong = [];
        for (const sample of samples) {
          if (sample.documentHeight !== first.documentHeight) {
            wrong.push(`at ${sample.requested}px the document is ${sample.documentHeight}, was ${first.documentHeight}`);
            break;
          }
        }
        for (const sample of samples) {
          if (Math.abs(sample.contentTop - first.contentTop) > 0.5) {
            wrong.push(`at ${sample.requested}px the content below moved ${(sample.contentTop - first.contentTop).toFixed(1)}px`);
            break;
          }
        }
        // Scroll anchoring compensating for a resize shows up as a scroll that
        // does not land where it was sent.
        const missed = samples.find((sample) => Math.abs(sample.scrollY - sample.requested) > 1);
        if (missed) wrong.push(`scrollTo(${missed.requested}) landed at ${missed.scrollY}`);
        const label = `[${width}px /] scrolling through the condense does not reflow the page`;
        console.log(`${wrong.length ? 'FAIL' : 'pass'}  ${label}${wrong.length ? ` — ${wrong.join('; ')}` : ''}`);
        if (wrong.length) failures.push(label);
      });
    }
  });

  // On a wide screen the hero once cropped two people out of the seated
  // photographs and laid the fade over what was left (2026-12-10). Every face
  // in the set sits between 8% and 76% of the way down the frame and the
  // leftmost one starts 14% in, so that part has to be in the box and clear of
  // the words, at every wide size.
  await withBrowser(async (visit) => {
    for (const [width, height] of [[1024, 768], [1440, 900], [1920, 1080], [2560, 1300]]) {
      await visit(`http://127.0.0.1:${PORT}/`, { width, height, mobile: false }, async (evaluate) => {
        const wrong = await evaluate(`(() => {
          const problems = [];
          const words = Math.max(...[...document.querySelectorAll('.hero__slide[data-on] .page__inner > *')].map((el) => {
            const range = document.createRange();
            range.selectNodeContents(el);
            return range.getBoundingClientRect().right;
          }));
          for (const img of document.querySelectorAll('.hero__photo img')) {
            img.hidden = false;
            const box = img.getBoundingClientRect();
            const [w, h] = [Number(img.getAttribute('width')), Number(img.getAttribute('height'))];
            const scale = Math.max(box.width / w, box.height / h);
            const [x, y] = getComputedStyle(img).objectPosition.split(' ').map((value) => parseFloat(value) / 100);
            const top = (h * scale - box.height) * y / (h * scale);
            const bottom = top + box.height / (h * scale);
            const left = box.left - (w * scale - box.width) * x;
            const name = img.getAttribute('src').split('/').pop();
            if (top > 0.08 || bottom < 0.76) problems.push(name + ' shows only ' + Math.round(top * 100) + '-' + Math.round(bottom * 100) + '% of its height');
            if (words > left + w * scale * 0.14) problems.push('the words reach ' + Math.round(words - left - w * scale * 0.14) + 'px into the people in ' + name);
          }
          const scroll = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          if (scroll > 1) problems.push('the page scrolls sideways by ' + scroll + 'px');
          return problems;
        })()`);
        const label = `[${width}px /] everybody in the hero photographs is in the frame and clear of the words`;
        console.log(`${wrong.length ? 'FAIL' : 'pass'}  ${label}${wrong.length ? ` — ${wrong.join('; ')}` : ''}`);
        if (wrong.length) failures.push(label);
      });
    }
  });

  // Two on a phone, then as many as fit, up to four (developer, 2026-12-11).
  // Two across the full page made every portrait 530px wide and 660px tall, so
  // one row filled the window.
  await withBrowser(async (visit) => {
    for (const [width, height, columns] of [[390, 844, 2], [640, 900, 2], [768, 1024, 3], [1024, 768, 4], [1440, 900, 4], [2560, 1300, 4]]) {
      await visit(`http://127.0.0.1:${PORT}/soubor/`, { width, height, mobile: width < 640 }, async (evaluate) => {
        const lists = await evaluate(`[...document.querySelectorAll('.ensemble')].map((list) => ({
          columns: getComputedStyle(list).gridTemplateColumns.split(' ').length,
          portrait: Math.max(...[...list.querySelectorAll('.ensemble__portrait')].map((el) => el.getBoundingClientRect().width)),
        }))`);
        const wrong = [];
        for (const list of lists) {
          if (list.columns !== columns) wrong.push(`${list.columns} columns, expected ${columns}`);
          if (list.portrait > 300) wrong.push(`a portrait is ${Math.round(list.portrait)}px wide`);
        }
        const label = `[${width}px /soubor/] ${columns} portraits side by side`;
        console.log(`${wrong.length ? 'FAIL' : 'pass'}  ${label}${wrong.length ? ` — ${wrong.join('; ')}` : ''}`);
        if (wrong.length) failures.push(label);
      });
    }
  });

  // The ground rides on main (and the masthead spacer), not body - body has to
  // stay transparent or Safari extends white under the footer; see the
  // generic check on the ground past the end of the page. It is flat colour,
  // and the thing worth asserting about flat colour is that it is EXACTLY --ground -
  // that value is the ground every contrast ratio in this file is measured
  // against, so if it drifts, every one of those measurements is quietly wrong.
  await withBrowser(async (visit) => {
    await visit(`http://127.0.0.1:${PORT}/`, { width: 390, height: 844 }, async (evaluate) => {
      const measured = await evaluate(`(() => {
        const style = getComputedStyle(document.querySelector('main'));
        return { image: style.backgroundImage, colour: style.backgroundColor };
      })()`);
      const wrong = [];
      if (measured.image !== 'none') wrong.push(`main carries a background image again: ${measured.image}`);
      if (measured.colour !== 'rgb(255, 255, 255)') wrong.push(`the ground is ${measured.colour}, not --ground`);
      const label = '[/] the ground is flat --ground on main';
      console.log(`${wrong.length ? 'FAIL' : 'pass'}  ${label}${wrong.length ? ` — ${wrong.join('; ')}` : ''}`);
      if (wrong.length) failures.push(label);
    });
  });

  // The photo browser (DEV-16), driven with real input over DevTools: a tap,
  // a touch drag, keys pressed rather than events built in the page. That is
  // the difference between testing the browser and testing its handlers -
  // a synthetic Escape, for one, never reaches the dialog at all.
  {
    const KEYS = { Escape: 27, ArrowRight: 39, ArrowLeft: 37, ArrowDown: 40 };
    const report = (label, problem) => {
      console.log(`${problem ? 'FAIL' : 'pass'}  ${label}${problem ? ` — ${problem}` : ''}`);
      if (problem) failures.push(label);
    };
    const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const centreOf = (evaluate, selector) => evaluate(`(() => {
      const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2, left: box.left, width: box.width };
    })()`);
    const tap = async (cdp, { x, y }) => {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      }
      await pause(450);
    };
    const press = async (cdp, key) => {
      const code = KEYS[key];
      await cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code: key, windowsVirtualKeyCode: code });
      await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
      await pause(450);
    };
    const swipe = async (cdp, { x, y }, dx, dy = 0, settle = 450) => {
      await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let step = 1; step <= 12; step += 1) {
        await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * step) / 12, y: y + (dy * step) / 12 }] });
        await pause(16);
      }
      await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await pause(settle);
    };
    const state = `(() => {
      const dialog = document.querySelector('[data-browser]');
      const slide = dialog.querySelector('.browser__slide:not([inert])');
      return {
        open: dialog.open,
        key: slide?.dataset.key,
        count: dialog.querySelector('[data-browser-count]').textContent,
        photo: slide ? [...slide.querySelectorAll('[data-photo]')].findIndex((img) => img.hasAttribute('data-active')) : null,
        flipped: Boolean(slide?.querySelector('[data-flipped]')),
        backLink: slide?.querySelector('.deck__face--back:not([inert]) a')?.getAttribute('href') ?? null,
        // The face turned away is hidden outright, so nothing on it (the
        // story bars) can show through the other side in Safari.
        hiddenAway: slide ? [...slide.querySelectorAll('.deck__face[inert]')].every((face) => getComputedStyle(face).visibility === 'hidden') : null,
        focusInside: dialog.contains(document.activeElement),
        focus: { opens: document.activeElement.dataset.browserOpen ?? null, photo: document.activeElement.dataset.browserPhoto ?? null },
        locked: document.documentElement.classList.contains('browser-open'),
        // Each card moves on its own; under reduced motion none may animate.
        track: [...new Set([...dialog.querySelectorAll('.browser__slide')].map((slide) => slide.firstElementChild.style.transition))].join(' | '),
      };
    })()`;

    // A step that throws - no browser on the page, an element missing - is a
    // failure to report, not a reason to stop the rest of the suite.
    const guarded = (label, body) => async (...args) => {
      try {
        await body(...args);
      } catch (error) {
        report(label, `could not be driven: ${error.message}`);
      }
    };

    await withBrowser(async (visit) => {
      await visit(`http://127.0.0.1:${PORT}/soubor/`, { width: 390, height: 844 }, guarded('[390px /soubor/] photo browser', async (evaluate, screenshot, cdp) => {
        await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
        const first = people.filter((person) => person.group === 'soubor').sort((a, b) => a.order - b.order);

        await evaluate(`document.querySelector('[data-browser-open="${first[0].id}"]').scrollIntoView({ block: 'center' })`);
        await tap(cdp, await centreOf(evaluate, `[data-browser-open="${first[0].id}"] img`));
        let s = await evaluate(state);
        report('[390px /soubor/] a portrait opens the browser at that person',
          !s.open ? 'the browser did not open'
            : s.key !== first[0].id ? `it opened at ${s.key}`
              : !s.locked ? 'the page under it still scrolls'
                : !s.focusInside ? 'focus stayed outside the browser' : null);

        // The neighbours wait behind, as on the iPhone's app switcher:
        // smaller, dimmer and lower in the stack than the card in front.
        const depth = await evaluate(`(() => {
          const slides = [...document.querySelectorAll('[data-browser] .browser__slide')];
          const front = slides.findIndex((slide) => !slide.inert);
          const read = (slide) => ({
            scale: new DOMMatrix(getComputedStyle(slide.firstElementChild).transform).a,
            opacity: Number(getComputedStyle(slide.firstElementChild).opacity),
            z: Number(slide.style.zIndex),
          });
          return { front: read(slides[front]), next: read(slides[front + 1]) };
        })()`);
        report('[390px /soubor/] the next card waits smaller and dimmer behind the one in front',
          depth.next.scale >= depth.front.scale ? `the next card is at scale ${depth.next.scale}, the front one at ${depth.front.scale}`
            : depth.next.opacity >= depth.front.opacity ? `the next card is as bright as the front one (${depth.next.opacity})`
              : depth.next.z >= depth.front.z ? 'the next card is stacked above the one in front' : null);

        const viewport = await centreOf(evaluate, '[data-browser-viewport]');
        await swipe(cdp, viewport, -170);
        s = await evaluate(state);
        report('[390px /soubor/] a touch drag to the left brings the next person',
          s.key !== first[1].id ? `after the drag ${s.key} is in front, expected ${first[1].id}` : null);

        const photos = await centreOf(evaluate, '.browser__slide:not([inert]) [data-photos]');
        await tap(cdp, { x: photos.left + photos.width * 0.8, y: photos.y });
        s = await evaluate(state);
        report('[390px /soubor/] a tap on the photo shows that person\'s next photo',
          s.photo !== 1 ? `photo ${s.photo} is showing, expected 1` : null);

        await press(cdp, 'ArrowRight');
        s = await evaluate(state);
        report('[390px /soubor/] the right arrow key brings the next person',
          s.key !== first[2].id ? `${s.key} is in front, expected ${first[2].id}` : null);

        await tap(cdp, await centreOf(evaluate, '.browser__slide:not([inert]) .deck__face:not([inert]) [data-flip]'));
        s = await evaluate(state);
        report('[390px /soubor/] the card turns over to a link to their own page',
          !s.flipped ? 'the card did not turn'
            : s.backLink !== `/soubor/${first[2].id}/` ? `the back links to ${s.backLink}`
              : !s.hiddenAway ? 'the front is still visible behind the back, so its story bars can show through' : null);

        await press(cdp, 'Escape');
        s = await evaluate(state);
        report('[390px /soubor/] Escape closes the browser and focus returns to the last person\'s portrait',
          s.open ? 'the browser is still open'
            : s.locked ? 'the page is still locked'
              : s.focus.opens !== first[2].id ? `focus is on ${JSON.stringify(s.focus)}, expected ${first[2].id}'s portrait` : null);

        // Dragged down off the screen, the card closes the browser, and the
        // neighbours fade out with it rather than vanishing when it closes.
        await evaluate(`document.querySelector('[data-browser-open="${first[0].id}"]').scrollIntoView({ block: 'center' })`);
        await tap(cdp, await centreOf(evaluate, `[data-browser-open="${first[0].id}"] img`));
        await swipe(cdp, await centreOf(evaluate, '[data-browser-viewport]'), 0, 220, 60);
        const neighbours = await evaluate(`(() => {
          const slides = [...document.querySelectorAll('[data-browser] .browser__slide')];
          const front = slides.findIndex((slide) => !slide.inert);
          const next = slides[front + 1].firstElementChild;
          return { opacity: next.style.opacity, transition: next.style.transition };
        })()`);
        await pause(450);
        s = await evaluate(state);
        report('[390px /soubor/] a drag down closes the browser and focus returns to the portrait',
          s.open ? 'the browser is still open after the drag'
            : s.focus.opens !== first[0].id ? `focus is on ${JSON.stringify(s.focus)}, expected ${first[0].id}'s portrait` : null);
        report('[390px /soubor/] the neighbours fade out with the card dragged away',
          neighbours.opacity !== '0' ? `the next card stays at opacity ${neighbours.opacity} while the browser closes`
            : !/opacity/.test(neighbours.transition) ? `the next card does not fade (transition: ${neighbours.transition || 'none'})` : null);

        // A tap on a neighbour peeking in at the edge still goes to it; a tap
        // on the ground around the card closes the browser.
        await evaluate(`document.querySelector('[data-browser-open="${first[0].id}"]').scrollIntoView({ block: 'center' })`);
        await tap(cdp, await centreOf(evaluate, `[data-browser-open="${first[0].id}"] img`));
        const card = await centreOf(evaluate, '.browser__slide:not([inert]) .browser__card');
        await tap(cdp, { x: 385, y: card.y });
        s = await evaluate(state);
        report('[390px /soubor/] a tap on the neighbour peeking in brings it to the front',
          !s.open ? 'the tap closed the browser'
            : s.key !== first[1].id ? `${s.key} is in front, expected ${first[1].id}` : null);

        const ground = await evaluate(`(() => {
          const card = document.querySelector('.browser__slide:not([inert]) .browser__card').getBoundingClientRect();
          const viewport = document.querySelector('[data-browser-viewport]').getBoundingClientRect();
          return { x: card.left + card.width / 2, y: (card.bottom + viewport.bottom) / 2 };
        })()`);
        await tap(cdp, ground);
        s = await evaluate(state);
        report('[390px /soubor/] a tap on the ground around the card closes the browser',
          s.open ? 'the browser is still open'
            : s.locked ? 'the page is still locked'
              : s.focus.opens !== first[1].id ? `focus is on ${JSON.stringify(s.focus)}, expected ${first[1].id}'s portrait` : null);
      }));

      // A trackpad: two fingers sideways move one card per gesture, however
      // many wheel events the gesture and its momentum send.
      await visit(`http://127.0.0.1:${PORT}/soubor/`, { width: 1280, height: 800, mobile: false }, guarded('[1280px /soubor/] photo browser', async (evaluate, screenshot, cdp) => {
        await evaluate(`document.querySelector('[data-browser-open]').click()`);
        await pause(300);
        for (let event = 0; event < 30; event += 1) {
          await cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 640, y: 400, deltaX: 14, deltaY: 0 });
          await pause(12);
        }
        await pause(500);
        const s = await evaluate(state);
        report('[1280px /soubor/] one sideways trackpad gesture moves one card',
          s.count !== `2 / ${people.length}` ? `after one gesture the browser shows ${s.count}` : null);
      }));

      await visit(`http://127.0.0.1:${PORT}/fotky/`, { width: 390, height: 844 }, guarded('[390px /fotky/] photo browser', async (evaluate, screenshot, cdp) => {
        const shown = productions.filter((production) => production.photos.length > 0);
        const selector = `[data-browser-open="${shown[0].slug}"][data-browser-photo="2"]`;
        await evaluate(`document.querySelector('${selector}').scrollIntoView({ block: 'center' })`);
        await tap(cdp, await centreOf(evaluate, selector));
        let s = await evaluate(state);
        report('[390px /fotky/] a thumbnail opens the browser at that photograph',
          !s.open || s.key !== shown[0].slug || s.photo !== 2 ? `opened ${JSON.stringify({ open: s.open, key: s.key, photo: s.photo })}` : null);

        await press(cdp, 'ArrowDown');
        await press(cdp, 'Escape');
        s = await evaluate(state);
        report('[390px /fotky/] Escape closes it and focus returns to the photo last shown',
          s.open ? 'the browser is still open'
            : s.focus.opens !== shown[0].slug || s.focus.photo !== '3' ? `focus is on ${JSON.stringify(s.focus)}, expected the fourth thumbnail` : null);
      }));

      // Opening and closing take the menu's beats: the ground fades in, the
      // row rises over it, and the cross fades it all out rather than the
      // browser vanishing in one frame. Under reduced motion both snap.
      const openAndClose = `(async () => {
        const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
        const dialog = document.querySelector('[data-browser]');
        document.querySelector('[data-browser-open]').click();
        await wait(30);
        const slide = dialog.querySelector('.browser__slide:not([inert])');
        const opening = {
          ground: getComputedStyle(dialog).animationName,
          veil: getComputedStyle(dialog.querySelector('.browser__veil')).animationName,
          row: getComputedStyle(slide).animationName,
          bar: getComputedStyle(dialog.querySelector('.browser__bar')).animationName,
        };
        await wait(700);
        const settled = { opacity: getComputedStyle(slide).opacity, transform: getComputedStyle(slide).transform };
        dialog.querySelector('[data-browser-close]').click();
        await wait(60);
        const leaving = { open: dialog.open, opacity: +getComputedStyle(dialog.querySelector('[data-browser-track]')).opacity };
        await wait(400);
        return { opening, settled, leaving, closed: !dialog.open, arriving: dialog.hasAttribute('data-arriving') };
      })()`;
      for (const reducedMotion of [false, true]) {
        const tag = reducedMotion ? 'reduced-motion /fotky/' : '390px /fotky/';
        await visit(`http://127.0.0.1:${PORT}/fotky/`, { width: 390, height: 844, reducedMotion }, guarded(`[${tag}] photo browser opening`, async (evaluate) => {
          const s = await evaluate(openAndClose);
          const names = Object.values(s.opening);
          report(`[${tag}] the browser ${reducedMotion ? 'opens at once' : 'opens in beats: ground, then the row, then the bar'}`,
            reducedMotion ? (names.some((name) => name !== 'none') ? `it still animates (${names.join(', ')})` : null)
              : names.join(', ') !== 'browser-ground, browser-fade-in, browser-rise, browser-fade-in' ? `animations were ${names.join(', ')}`
                : s.settled.opacity !== '1' || s.settled.transform !== 'none' ? `the row did not settle (${JSON.stringify(s.settled)})` : null);
          report(`[${tag}] the cross ${reducedMotion ? 'closes it at once' : 'fades it out, then closes it'}`,
            !s.closed ? 'the browser is still open'
              : s.arriving ? 'data-arriving was left on, so the next open would not play'
                : reducedMotion ? (s.leaving.open ? 'it lingered open under reduced motion' : null)
                  : !s.leaving.open || !(s.leaving.opacity < 1) ? `it closed in one frame (${JSON.stringify(s.leaving)})` : null);
        }));
      }

      // Reduced motion: the row, the turn and the photo change all snap.
      await visit(`http://127.0.0.1:${PORT}/soubor/`, { width: 390, height: 844, reducedMotion: true }, guarded('[reduced-motion /soubor/] photo browser', async (evaluate, screenshot, cdp) => {
        await evaluate(`document.querySelector('[data-browser-open]').click()`);
        await pause(200);
        await press(cdp, 'ArrowRight');
        const s = await evaluate(state);
        const durations = await evaluate(`(() => {
          const slide = document.querySelector('.browser__slide:not([inert])');
          return {
            turn: getComputedStyle(slide.querySelector('.deck__flip')).transitionDuration,
            photo: getComputedStyle(slide.querySelector('[data-photos] img') ?? slide).transitionDuration,
          };
        })()`);
        report('[reduced-motion /soubor/] the browser snaps: no slide, turn or photo animation',
          s.track !== 'none' ? `the row moves with ${s.track}`
            : !/^0s(, 0s)*$/.test(durations.turn) ? `the card turns over ${durations.turn}`
              : !/^0s(, 0s)*$/.test(durations.photo) ? `the photo fades over ${durations.photo}` : null);
      }));
    });
  }

} finally {
  server.close();
  server.closeAllConnections?.();
}

if (failures.length > 0) {
  console.error(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log(`\nall checks passed: ${EXPECTED_ROUTES.length} routes x ${widths.length} widths`);
