// Posters for titles that are played but have no production page yet.
//
// A production with a page keeps its poster in its own file under
// src/content/productions/. Toníkova cesta has dates and a poster but no page
// (she has not sent an annotation), so its poster is looked up by the title
// used in data/program.json. Move it into the production file, and delete the
// entry here, when that page is added.
const POSTERS_BY_TITLE = {
  'Toníkova cesta': {
    src: '/assets/posters/tonikova-cesta.jpg',
    alt: 'Malovaný plakát na žlutém pozadí: kluk s batohem stojí před obří otevřenou knihou, ze které stoupá barevný svět s hradem, duhou, motýly a drakem.',
    width: 820,
    height: 1160,
  },
};

export function posterForTitle(title) {
  return POSTERS_BY_TITLE[title];
}
