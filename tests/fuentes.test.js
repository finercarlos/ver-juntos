import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSource, sourceLabel, isTwitchVod } from '../js/sources.js';

test('enlaces de YouTube', () => {
  const yt = { kind: 'youtube', id: 'dQw4w9WgXcQ' };
  for (const u of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=30', 'youtu.be/dQw4w9WgXcQ?si=abc', 'https://m.youtube.com/live/dQw4w9WgXcQ', 'youtube.com/shorts/dQw4w9WgXcQ'])
    assert.deepEqual(parseSource(u), yt, u);
});
test('enlaces de Twitch: canal y vídeo grabado', () => {
  assert.deepEqual(parseSource('twitch.tv/Ibai'), { kind: 'twitch', id: 'ibai' });
  const vod = parseSource('https://www.twitch.tv/videos/123456');
  assert.equal(vod.id, 'v:123456');
  assert.ok(isTwitchVod(vod));
  assert.equal(sourceLabel(vod), 'un vídeo grabado de Twitch');
});
test('lo que no vale se explica', () => {
  assert.throws(() => parseSource(''), /Pega el enlace/);
  assert.throws(() => parseSource('https://www.youtube.com/@canal'), /canal/);
  assert.throws(() => parseSource('https://vimeo.com/1'), /YouTube o de Twitch/);
  assert.throws(() => parseSource('twitch.tv/directory'), /canal/);
});
