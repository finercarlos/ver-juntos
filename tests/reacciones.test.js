import test from 'node:test';
import assert from 'node:assert/strict';
import { EMOJIS, packReaction, unpackReaction } from '../js/reactions.js';

test('cada reacción va y vuelve, y cabe en las reglas (16 letras)', () => {
  EMOJIS.forEach((e, i) => {
    const s = packReaction(i, 99);
    assert.ok(s.length <= 16);
    assert.equal(unpackReaction(s), e);
  });
});

test('los estados normales no son reacciones', () => {
  for (const s of ['ok', 'ad', 'buffering', 'user-paused', '', undefined, 'r:9:1', 'r:0:1:x']) assert.equal(unpackReaction(s), null);
});
