// Unit tests for shortBio(): what the back of a card on /soubor/ says.
// Run with `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { shortBio, WHOLE_UP_TO } from '../src/lib/short-bio.js';

test('no bio gives nothing', () => {
  assert.equal(shortBio(undefined), undefined);
  assert.equal(shortBio(''), undefined);
});

test('a short bio is shown whole, even when it has two sentences', () => {
  const bio = 'Studuje na Pražské konzervatoři. Hrál ve filmu Vlny a v seriálu Limity.';
  assert.equal(shortBio(bio), bio);
});

test('exactly at the limit is still whole', () => {
  const bio = `${'a'.repeat(WHOLE_UP_TO - 1)}.`;
  assert.equal(shortBio(bio), bio);
});

test('a long bio gives its first sentence', () => {
  const bio = `Herec a hudební skladatel. ${'Dlouhé povídání. '.repeat(10)}`;
  assert.equal(shortBio(bio), 'Herec a hudební skladatel.');
});

test('an exclamation mark ends a sentence too', () => {
  const bio = `Je to herečka! ${'Další věta o ní. '.repeat(10)}`;
  assert.equal(shortBio(bio), 'Je to herečka!');
});

test('a full stop inside a sentence does not end it without a capital after it', () => {
  const bio = `Hraje od r. 2021 v souboru. ${'Další věta. '.repeat(15)}`;
  assert.equal(shortBio(bio), 'Hraje od r. 2021 v souboru.');
});

test('one long sentence is cut at a word, with an ellipsis', () => {
  const bio = `${'slovo '.repeat(40)}konec`;
  const short = shortBio(bio);
  assert.ok(short.length <= WHOLE_UP_TO + 1, `${short.length} characters`);
  assert.ok(short.endsWith('slovo…'), short);
});

// Against the real roster: every short bio is non-empty, the start of the
// bio, and shorter than it whenever the bio is over the limit.
test('every bio in people.json shortens to its own opening', () => {
  const people = JSON.parse(readFileSync(new URL('../src/content/people.json', import.meta.url), 'utf8'));
  for (const person of people.filter((entry) => entry.bio)) {
    const short = shortBio(person.bio);
    assert.ok(short.length > 0, person.id);
    assert.ok(person.bio.startsWith(short.replace(/…$/, '')), `${person.id}: ${short}`);
    if (person.bio.length > WHOLE_UP_TO) assert.ok(short.length < person.bio.length, `${person.id} was not shortened`);
  }
});
