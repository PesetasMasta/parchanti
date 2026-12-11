// Content model. The dominant risk in this project has been content
// integrity: a name the client asked to remove reappearing, a corrected
// spelling reverting, a production crediting someone who does not exist.
// Every person reference is therefore validated against the people list at
// build time - z.enum over the actual slugs - so that class of error fails
// the build instead of shipping.
import { defineCollection } from 'astro:content';
import { glob, file } from 'astro/loaders';
import { z } from 'astro/zod';
import peopleData from './content/people.json';

const picture = z.object({
  src: z.string(),
  alt: z.string(),
  width: z.number().int(),
  height: z.number().int(),
});

const personSlug = z.enum(peopleData.map((person) => person.id) as [string, ...string[]]);

// One rendered line of a credits list. A part with a slug renders as a link
// to that person's page; a part without one is plain text (external names,
// "na motivy knih Jaroslava Foglara").
const creditRow = z.object({
  label: z.string(),
  parts: z.array(z.object({
    text: z.string(),
    slug: personSlug.optional(),
  })),
});

// Somebody in a cast. Nearly always a slug; a plain name is for someone who
// performs but has no page here (Šimon Novák and Agáta Zachová, 2026-12-10:
// she asked for both to be credited and sent nothing to put on a page). The
// name renders as text, so it cannot become a link to nowhere.
const castMember = z.union([personSlug, z.object({ name: z.string() })]);

const productions = defineCollection({
  loader: glob({
    pattern: '*.json',
    base: './src/content/productions',
    // Entry IDs are the route slugs; make the derivation explicit rather than
    // trusting the default (which may transform the filename).
    generateId: ({ entry }) => entry.replace(/\.json$/, ''),
  }),
  schema: z.object({
    // Two-part titles are a design device, not a rule: "Rychlé šípy /
    // a záhada klubovny" is a name plus a subtitle and reads as two sizes,
    // while "Hra lásky a náhody" is one phrase and must read as one heading
    // (client, 2026-08-31). A production with no subtitle simply omits
    // titleRest rather than being special-cased per slug in three templates.
    titleLead: z.string(),
    titleRest: z.string().optional(),
    // Optional since 2026-09-11, when Červánky arrived before its premiere.
    // Toníkova cesta's was written here from her annotation, at the developer's
    // request (2026-12-10); the others are hers. A production without one renders a card that does not turn over, which
    // the deck already handles - there is nothing on the back to show.
    blurb: z.string().optional(),
    // Paragraphs are separated by a blank line.
    annotation: z.string(),
    creditsBefore: z.array(creditRow),
    // Cast as alternation groups: [["a"], ["b", "c"]] renders as "A, B / C".
    // Slugs, not names - names come from the people collection, so the
    // cross-linking is never maintained by hand. A person without a page is
    // { "name": "..." } instead.
    cast: z.array(z.array(castMember)),
    creditsAfter: z.array(creditRow),
    // Real fields, not prose inside creditsAfter: the program page renders
    // both beside every date (client, 2026-08-31), and parsing "1 h 15 min,
    // bez přestávky" back out of a credit row is not a data model.
    // Optional because Toníkova cesta has no confirmed one yet.
    durationMinutes: z.number().int().positive().optional(),
    ageRating: z.string().optional(),
    // The mini poster she asks for beside every date. All four productions
    // have one now. Until 2026-09-09 the rest rendered a grey blank, on the rule
    // that a photo panel is not a substitute for a poster; they now render a
    // photograph under a "Připravujeme" badge instead. The rule it replaced
    // was right about the risk and wrong about the remedy - see
    // src/lib/stand-in.js, where the badge is the part doing the work.
    poster: z.object({
      src: z.string(),
      alt: z.string(),
      width: z.number().int(),
      height: z.number().int(),
    }).optional(),
    // All three optional since 2026-09-11: a production that has not opened
    // has no audience rating, nothing quoted about it and no i-divadlo page.
    // That is a real state the schema did not model - it was written when both
    // productions had been playing for a year - and Toníkova cesta needs the
    // same. The press block is skipped entirely rather than printing an
    // empty score above a link to nowhere.
    score: z.string().optional(),
    // Quotations from real named people; text is verbatim and case-exact.
    quotes: z.array(z.object({
      text: z.string(),
      author: z.string(),
      rating: z.string(),
      date: z.string(),
    })).default([]),
    idivadlo: z.string().url().optional(),
    photos: z.array(z.object({
      src: z.string(),
      alt: z.string(),
      width: z.number().int(),
      height: z.number().int(),
    })),
    order: z.number().int(),
  }),
});

const people = defineCollection({
  loader: file('./src/content/people.json'),
  schema: z.object({
    name: z.string(),
    // Her own wording from the roster she sent 2026-08-31, verbatim -
    // "umělecký šéf divadla, režisér, scénograf, herec", not our "hraje".
    role: z.string(),
    // Which of her two lists this person is on. The page separates them
    // under their own headings, so it cannot be derived from the credits.
    group: z.enum(['soubor', 'host']),
    // Her numbering from the roster she sent, which is the billing order.
    // Explicit because getCollection() returns entries sorted by id, not in
    // file order - the old page was alphabetical by slug without anyone
    // meaning it to be.
    order: z.number().int().positive(),
    // The main photo, shown on the roster and first on the person's page.
    // Still optional: the company's own portraits arrived 2026-12-10 for
    // eleven people, and whoever has none gets a drawn placeholder.
    portrait: picture.optional(),
    // The rest of that person's portraits: on their own page (client,
    // 2026-12-06), and since DEV-16 (2026-12-11) also stepped through like a
    // story in the photo browser on /soubor/, the developer's pick.
    morePhotos: z.array(picture).default([]),
    // Optional: two members have no researched sentence yet, and their pages
    // must render without one rather than showing a gap.
    bio: z.string().optional(),
  }),
});

export const collections = { productions, people };
