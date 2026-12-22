import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Controller, PROFILES, predict, median, parseTime, formatTime, formatDelta } from '../js/sync.js';

// Reproductor de mentira: avanza con el reloj de la prueba, a la velocidad que le pidan.
function fake(pos, { noRate = false, stuck = false } = {}) {
  return {
    ready: true, noRate, _pos: pos, _rate: 1, _state: 'playing', seeks: 0,
    state() { return this._state; }, pos() { return this._pos; },
    setRate(r) { this._rate = r; }, seek(t) { this.seeks++; if (!stuck) this._pos = t; },
    play() { this._state = 'playing'; }, pause() { this._state = 'paused'; },
    advance(s) { if (this._state === 'playing') this._pos += s * this._rate; },
  };
}
// Simula `secs` segundos de sala, con un paso cada 250 ms como en la página.
function run(player, start, secs) {
  const c = new Controller(player, PROFILES.desktop);
  let st; const seen = new Set();
  for (let ms = 0; ms <= secs * 1000; ms += 250) {
    st = c.step(start + ms / 1000, true, 1e6 + ms); seen.add(st);
    player.advance(0.25);
  }
  return { c, st, seen, err: player.pos() - (start + secs + 0.25) };
}

test('un desfase grande se corrige con un salto', () => {
  const p = fake(100), r = run(p, 160, 20);
  assert.ok(p.seeks >= 1);
  assert.ok(Math.abs(r.err) < 0.1, `quedó a ${r.err}`);
  assert.equal(r.st, 'ok');
});
test('un desfase pequeño se corrige con la velocidad, sin saltos', () => {
  const p = fake(100.4), r = run(p, 100, 15);
  assert.equal(p.seeks, 0);
  assert.ok(Math.abs(r.err) < 0.1, `quedó a ${r.err}`);
  assert.equal(p._rate, 1);
});
test('si el punto no se alcanza, lo dice en vez de saltar sin parar', () => {
  const p = fake(100, { stuck: true }), r = run(p, 200, 40);
  assert.ok(r.seen.has('unreachable'));
  assert.ok(p.seeks < 12);
});
test('si la sala está en pausa, pausa el vídeo sin contarlo como pausa del usuario', () => {
  const p = fake(50), c = new Controller(p, PROFILES.desktop);
  assert.equal(c.step(50, false, 1e6), 'paused-room');
  assert.equal(p.state(), 'paused');
  assert.ok(c.ownPause);
});
test('tiempos', () => {
  assert.equal(parseTime('1:23:45'), 5025);
  assert.equal(parseTime('83:10'), 4990);
  assert.equal(parseTime('1:02,5'), 62.5);
  assert.equal(parseTime('hola'), null);
  assert.equal(formatTime(5025), '1:23:45');
  assert.equal(formatTime(62.55, 1), '1:02,5');
  assert.equal(formatTime(null), '--:--');
  assert.equal(formatDelta(-0.04), '0,0 s');
  assert.equal(formatDelta(1.24), '+1,2 s');
  assert.equal(predict(10, 1000, true, 3000), 12);
  assert.equal(predict(10, 1000, false, 3000), 10);
  assert.equal(median([3, 1, 2]), 2);
});
