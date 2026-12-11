// The behaviour half of src/styles/card-flip.css, shared by the homepage deck
// and the photo browser.

// The face turned away is still in the document, so it has to be taken out of
// the tab order and out of the accessibility tree by hand -
// backface-visibility only hides it from the eye. Without this both buttons
// that turn the card are reachable at once and neither makes sense.
export function faces(card) {
  const flipped = card.hasAttribute('data-flipped');
  for (const face of card.querySelectorAll('.deck__face')) {
    const back = face.classList.contains('deck__face--back');
    const away = back !== flipped;
    face.inert = away;
    face.setAttribute('aria-hidden', away ? 'true' : 'false');
  }
}

// Turn a card to the given side and put focus on the button that turns it
// back, which would otherwise stay on a button that has just turned away.
export function turn(card, flipped, { focus = false } = {}) {
  card.toggleAttribute('data-flipped', flipped);
  faces(card);
  if (focus) card.querySelector('.deck__face:not([inert]) [data-flip]')?.focus();
}
