// The bio on the back of a card in the photo browser on /soubor/: the whole
// bio when it is short, otherwise its first sentence. Not a field in
// people.json, so there is no second text to keep in step with the first;
// the full bio stays on the person's own page, one link away (DEV-16,
// 2026-12-11).
//
// A sentence ends at . ! ? or … followed by a space and a capital letter.
// An abbreviation followed by a capitalised name ("prof. Novák") would end
// it early; none of the bios has one, and the test over people.json would
// show it if one arrived.
export const WHOLE_UP_TO = 140;

export function shortBio(bio) {
  if (!bio) return undefined;
  const text = bio.trim();
  if (text.length <= WHOLE_UP_TO) return text;
  const first = text.match(/^[\s\S]+?[.!?…](?=\s+\p{Lu})/u);
  if (first) return first[0];
  // One long sentence: cut at the last space that fits.
  const cut = text.slice(0, WHOLE_UP_TO);
  return `${cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:–-]+$/u, '')}…`;
}
