import { parseSource, sourceLabel, isTwitchVod } from './sources.js';
import { YouTubePlayer, TwitchPlayer } from './players.js';
import { Controller, PROFILES, predict, median, parseTime, formatTime, formatDelta, SYNC_OK } from './sync.js';
import { initDb, serverNow, newRoomId, createRoom, getRoomSource, RoomConn, onConnectedChange } from './room.js';
import { fx } from './fx.js';
import { EMOJIS, packReaction, unpackReaction } from './reactions.js';

const $ = id => document.getElementById(id);
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};

const MOBILE = matchMedia('(pointer: coarse)').matches;
const PROFILE = MOBILE ? PROFILES.mobile : PROFILES.desktop;
const CAN_SHARE = MOBILE && !!navigator.share;
const DEBUG = new URLSearchParams(location.search).has('debug');

// ---------- Tema ----------
const THEMES = ['auto', 'light', 'dark'];
const THEME_NAMES = { auto: 'automático (el del sistema)', light: 'claro', dark: 'oscuro' };
function applyTheme(t) {
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  $('themeBtn').dataset.t = t;
  $('themeBtn').setAttribute('aria-label', `Tema: ${THEME_NAMES[t]}. Cambiar`);
  $('themeBtn').title = `Tema ${THEME_NAMES[t]}`;
}
let theme = store.get('vj.theme', 'auto');
if (!THEMES.includes(theme)) theme = 'auto';
applyTheme(theme);
$('themeBtn').onclick = () => {
  theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
  store.set('vj.theme', theme); applyTheme(theme);
  toast(`Tema ${THEME_NAMES[theme]}`);
};

// ---------- Utilidades de interfaz ----------
let toastTimer;
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.hidden = false;
  requestAnimationFrame(() => { el.classList.add('show'); fx.pop(el, { y: 16, scale: 0.9 }); });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); setTimeout(() => (el.hidden = true), 250); }, 2200);
}
function show(screen) {
  for (const id of ['home', 'join', 'fatal', 'room']) $(id).hidden = id !== screen;
  fx.enter($(screen));
}
// «Sincronizado» se asienta con un pequeño rebote cada vez que se consigue.
fx.onClass($('syncState'), (now, prev) => {
  if (/\bok\b/.test(now) && !/\bok\b/.test(prev)) fx.pop($('syncState'), { y: 4, scale: 0.97 });
});
function fatal(title, text) { $('fatalTitle').textContent = title; $('fatalText').textContent = text; show('fatal'); }
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Identificador de este cliente: uno por pestaña, para que dos pestañas cuenten como dos personas.
const me = (() => {
  try {
    let id = sessionStorage.getItem('vj.id');
    if (!id) { id = 'c' + Math.random().toString(36).slice(2, 10); sessionStorage.setItem('vj.id', id); }
    return id;
  } catch { return 'c' + Math.random().toString(36).slice(2, 10); }
})();

// ---------- Arranque ----------
const params = new URLSearchParams(location.search);
const roomId = (params.get('sala') || '').toLowerCase().replace(/[^a-z0-9]/g, '');

window.__vjOk = true;   // ya no hace falta el aviso de «no se ha podido cargar» de index.html
if (!initDb()) {
  fatal('Falta configurar la base de datos', 'Quien ha publicado esta página tiene que poner los datos de Firebase en js/firebase-config.js. Está explicado en el README.');
} else if (!roomId) {
  showHome();
} else if (roomId.length !== 8) {
  fatal('El enlace está incompleto', 'El código de la sala tiene 8 letras y números, y a este le faltan o le sobran. Pide que te lo vuelvan a pasar.');
} else {
  showJoin();
}

function showHome() {
  show('home');
  $('nameCreate').value = store.get('vj.name', '');
  $('createForm').onsubmit = async e => {
    e.preventDefault();
    const err = $('createError'); err.hidden = true;
    let src;
    try { src = parseSource($('urlInput').value); } catch (ex) { err.textContent = ex.message; err.hidden = false; return; }
    const name = $('nameCreate').value.trim();
    if (!name) return;
    store.set('vj.name', name);
    const btn = e.submitter || $('createForm').querySelector('button');
    btn.disabled = true;
    const id = newRoomId();
    try {
      await withTimeout(createRoom(id, src, me), 8000);
    } catch {
      btn.disabled = false;
      err.textContent = 'No he podido crear la sala. Comprueba tu conexión e inténtalo de nuevo.'; err.hidden = false;
      return;
    }
    history.replaceState(null, '', `?sala=${id}`);
    enterRoom(id, src, name);
  };
}

async function showJoin() {
  show('join');
  $('joinWhat').textContent = 'Cargando la sala…';
  let src;
  try { src = await withTimeout(getRoomSource(roomId), 8000); } catch { src = undefined; }
  if (src === undefined) return fatal('No hay conexión', 'No he podido abrir la sala. Comprueba tu conexión y recarga la página.');
  if (!src) return fatal('Esta sala no existe', 'Puede que el enlace esté mal copiado. Pide que te lo vuelvan a pasar o crea una sala nueva.');
  $('joinWhat').textContent = `Vais a ver ${sourceLabel(src)}. Escribe tu nombre para entrar.`;
  const saved = store.get('vj.name', '');
  $('nameJoin').value = saved;
  $('joinForm').onsubmit = e => {
    e.preventDefault();
    const name = $('nameJoin').value.trim();
    if (!name) return;
    store.set('vj.name', name);
    enterRoom(roomId, src, name);
  };
  if (!saved) $('nameJoin').focus();
}

function withTimeout(p, ms) {
  return Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
}

// ---------- Sala ----------
let R = null;            // estado de la sala tal como está en la base de datos
let conn, player, ctrl, src;
let timers = [], unwatch = null;
let fine = parseFloat(store.get('vj.fine', '0')) || 0;
let manual = null;       // objetivo temporal: { base, at, until, follow? }
let userPaused = false;  // el usuario ha pausado su vídeo a mano
let lastStatus = 'loading';
let hostLast = null;     // último punto publicado por mí como anfitrión
let wasHost = false;
let lastHostId = null;
let connectedNow = true;
let joinedAligned = false; // ya se ha colocado con los demás al entrar

// «isTwitch» es solo el directo: un vídeo grabado de Twitch se sincroniza igual que YouTube.
const isTwitch = () => src.kind === 'twitch' && !isTwitchVod(src);
const mode = () => (isTwitch() ? 'free' : (R && R.mode) || 'host');
const amHost = () => mode() === 'host' && R && R.hostId === me;
const members = () => (R && R.members) || {};
const nameOf = id => (members()[id] && members()[id].name) || 'alguien';

function enterRoom(id, source, name) {
  src = source;
  show('room');
  document.body.classList.add('in-room');
  $('copyLink').hidden = false;
  $('copyLink').onclick = copyLink;
  if (CAN_SHARE) { $('copyLinkTxt').textContent = 'Invitar'; $('copyLink').setAttribute('aria-label', 'Invitar a la sala'); }
  document.body.classList.toggle('is-twitch', isTwitch());

  conn = new RoomConn(id, me);
  conn.join({ name, t: 0, at: serverNow(), playing: false, fine, status: 'loading' });
  unwatch = conn.watch(data => {
    if (!data) { leaveRoom(); fatal('La sala se ha cerrado', 'Esta sala ya no existe.'); return; }
    R = data;
    onRoomChange();
    readReactions();
  });
  onConnectedChange(ok => {
    connectedNow = ok;
    setNotice(ok ? '' : 'Se ha perdido la conexión con la sala. Reintentando…');
  });

  const Player = src.kind === 'twitch' ? TwitchPlayer : YouTubePlayer;
  player = new Player('player', source.id, {
    onReady: () => { setTimeout(checkSound, 1500); },
    onState: onPlayerState,
    onError: onPlayerError,
  });
  ctrl = new Controller(player, PROFILE);
  window.__vj = { get player() { return player; }, get R() { return R; }, roomPos, me, get ctrl() { return ctrl; }, get status() { return lastStatus; } };

  setupControls();
  setupReactions();
  updateFine();
  timers.push(
    setInterval(tick, 250),
    setInterval(publishMe, 1000),
    setInterval(renderClock, MOBILE ? 250 : 100),
    setInterval(renderPeople, 1000),
  );
  if (DEBUG) setupDebug();
  document.addEventListener('visibilitychange', onVisibility);
}

// Al cerrarse la sala: se para el vídeo y todo lo que se repetía.
function leaveRoom() {
  timers.forEach(clearInterval); timers = [];
  if (unwatch) { unwatch(); unwatch = null; }
  conn.leave();
  document.removeEventListener('visibilitychange', onVisibility);
  document.body.classList.remove('in-room');
  $('copyLink').hidden = true;
  if (player) player.destroy();
}

function copyLink() {
  const url = `${location.origin}${location.pathname}?sala=${conn.id}`;
  const done = () => toast('Enlace copiado. Pégalo en Discord.');
  // En el móvil se abre el menú de compartir; si se cierra sin elegir, no pasa nada.
  if (CAN_SHARE) {
    navigator.share({ title: 'Ver juntos', text: 'Entra a verlo conmigo, todos en el mismo segundo:', url }).catch(e => { if (e.name !== 'AbortError') prompt('Copia este enlace:', url); });
    return;
  }
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(url).then(done, () => prompt('Copia este enlace:', url));
  else prompt('Copia este enlace:', url);
}

// ---------- Reacciones ----------
let reactN = 0, reactUntil = 0;
const reactSeen = new Map();   // última reacción vista de cada persona
let reactReady = false;
function setupReactions() {
  let last = 0;
  $('reactions').querySelectorAll('button').forEach((b, i) => {
    b.onclick = () => {
      const now = Date.now();
      if (now - last < 250) return;
      last = now; reactUntil = now + 1500;
      reactN = (reactN + 1) % 100;
      conn.updateMe({ status: packReaction(i, reactN) });
      floatEmoji(EMOJIS[i], '');
      fx.ping(b);
    };
  });
}
function readReactions() {
  for (const [id, m] of Object.entries(members())) {
    const r = unpackReaction(m.status);
    if (!r || reactSeen.get(id) === m.status) continue;
    reactSeen.set(id, m.status);
    if (reactReady && id !== me) floatEmoji(r, m.name);   // las que ya estaban al entrar no se repiten
  }
  reactReady = true;
}
function floatEmoji(emoji, name) {
  const box = $('floats');
  if (document.hidden || box.childElementCount > 24) return;
  const el = document.createElement('div');
  el.className = 'float';
  el.style.left = 8 + Math.random() * 76 + '%';
  el.style.setProperty('--dx', (Math.random() * 40 - 20).toFixed(0) + 'px');
  const e = document.createElement('span'); e.textContent = emoji; el.append(e);
  if (name) { const n = document.createElement('small'); n.textContent = name; el.append(n); }
  box.append(el);
  setTimeout(() => el.remove(), 2600);
}

// ---------- Posiciones ----------
// Posición de un miembro ahora mismo, ya descontado su ajuste fino (es decir, en "tiempo de sala").
function memberRoomPos(m, now) {
  if (!m || m.t == null || m.at == null) return null;
  return predict(m.t, m.at, !!m.playing, now) - (m.fine || 0);
}
const fresh = (m, now) => m && m.at && now - m.at < 6000;

// Posición de referencia de la sala (en tiempo de sala).
function roomPos(now = serverNow()) {
  if (isTwitch()) return null;
  if (mode() === 'host') {
    if (!R || !R.ref) return null;
    return predict(R.ref.t, R.ref.at, !!R.ref.playing, now);
  }
  const xs = Object.entries(members())
    .filter(([id, m]) => (id === me ? player.playing() : fresh(m, now) && m.playing))
    .map(([id, m]) => (id === me ? player.pos() - fine : memberRoomPos(m, now)))
    .filter(v => v != null);
  return median(xs);
}
const roomPlaying = () => (mode() === 'host' ? !!(R && R.ref && R.ref.playing) : true);

function roomLatency(now = serverNow()) {
  const xs = Object.entries(members())
    .filter(([id, m]) => id === me || fresh(m, now))
    .map(([id, m]) => (id === me ? player.latency() : m.lat))
    .filter(v => v != null);
  return median(xs);
}

const notStarted = () => player.started === false;

// ---------- Bucle principal ----------
function tick() {
  if (!player || !player.ready || !R) return;
  const now = serverNow();
  if (isTwitch()) { lastStatus = player.playing() ? 'ok' : player.state(); return; }
  if (player.inAd()) { lastStatus = 'ad'; return; }   // al acabar el anuncio se ajusta solo
  // Hasta que no arranca no se le puede mover (ni publicar su 0:00 como punto de la sala).
  if (notStarted()) { lastStatus = 'tap-play'; return; }

  // Objetivo manual (botones, "Ir a" o "Ir con"): manda hasta que se alcanza.
  if (manual) {
    const target = manualTarget(now);
    if (target == null || now > manual.until) { manual = null; ctrl.release(); }
    else {
      const st = ctrl.step(target, true, now);
      lastStatus = st === 'ok' ? 'adjusting' : st;
      if (st === 'unreachable') {   // no se puede ir por delante del directo
        manual = null; ctrl.release();
        toast(player.isLive() ? 'Ya estás en lo más reciente del directo: no se puede adelantar más' : 'No se puede ir a ese punto del vídeo');
        return;
      }
      if (Math.abs(ctrl.lastErr) < 0.06 && st === 'ok') { manual = null; ctrl.release(); }
      if (amHost()) hostLast = { t: player.pos() - fine, at: now, playing: true };
      return;
    }
  }

  if (amHost()) return hostTick(now);
  if (mode() === 'host') {
    const rp = roomPos(now);
    if (rp == null) { lastStatus = 'waiting'; return; }
    if (userPaused) { ctrl.release(); lastStatus = 'user-paused'; return; }
    lastStatus = ctrl.step(rp + fine, roomPlaying(), now);
    return;
  }
  // Modo libre: nadie mueve el vídeo de nadie.
  if (ctrl.correcting) ctrl.release();
  const st = player.state();
  lastStatus = st === 'playing' ? 'free' : st === 'buffering' ? 'buffering' : 'user-paused';
}

function manualTarget(now) {
  if (manual.room) {   // al entrar en modo libre: ponerse donde están los demás
    const xs = Object.entries(members()).filter(([id, m]) => id !== me && fresh(m, now) && m.playing).map(([, m]) => memberRoomPos(m, now));
    const t = median(xs);
    return t == null ? null : t + fine;
  }
  if (manual.follow) {
    const m = members()[manual.follow];
    if (!fresh(m, now) || !m.playing) return null;
    return memberRoomPos(m, now) + fine;
  }
  return predict(manual.base, manual.at, true, now);
}

// El anfitrión publica su punto cuando cambia (pausa, salto, botones) y cada 10 s.
function hostTick(now) {
  if (ctrl.correcting) ctrl.release();
  // Con la pestaña oculta o el móvil bloqueado el navegador para el vídeo: eso no es una pausa del anfitrión.
  if (document.hidden || notStarted()) return;
  const st = player.state();
  lastStatus = 'host';
  if (st === 'buffering' || st === 'unstarted') return;
  const playing = st === 'playing';
  const cur = player.pos() - fine;
  const expected = hostLast ? predict(hostLast.t, hostLast.at, hostLast.playing, now) : null;
  const refMine = R.ref && R.ref.by === me;
  if (!hostLast || !refMine || playing !== hostLast.playing || Math.abs(cur - expected) > PROFILE.hostDrift || now - hostLast.at > 5000) {
    hostLast = { t: cur, at: now, playing };
    conn.setRef(hostLast);
  }
}

function publishMe() {
  if (!player || !conn) return;
  const now = serverNow();
  const data = { at: now, playing: player.playing(), fine, status: lastStatus };
  if (isTwitch()) data.lat = player.latency();
  else if (player.inAd()) data.status = 'ad';
  else if (notStarted()) data.playing = false;
  else data.t = player.pos();
  const c = player.clockMs();
  if (c) data.clock = c;
  if (Date.now() < reactUntil) delete data.status;   // no pisar una reacción recién enviada
  conn.updateMe(data);
}

// ---------- Diagnóstico (añadiendo &debug a la dirección de la sala) ----------
function setupDebug() {
  const log = [`${navigator.userAgent} | perfil ${MOBILE ? 'móvil' : 'escritorio'}`];
  const box = document.createElement('div');
  box.className = 'debug';
  box.innerHTML = '<button class="btn-plain">Copiar diagnóstico</button><pre></pre>';
  $('notice').after(box);
  const pre = box.querySelector('pre');
  box.querySelector('button').onclick = () => {
    navigator.clipboard.writeText(log.join('\n')).then(() => toast('Diagnóstico copiado'), () => toast('No se ha podido copiar'));
  };
  const n = (v, d = 2) => (v == null ? '-' : v.toFixed(d));
  timers.push(setInterval(() => {
    if (!player.ready) return;
    log.push(`${new Date().toLocaleTimeString('es-ES')} ${amHost() ? 'anf' : mode()} ${player.state()} ${lastStatus} pos=${n(player.pos())} err=${n(ctrl.lastErr)} sala=${n(roomPos())} vel=${ctrl.player.rate()}/${player.realRate()} adelanto=${n(ctrl.lead)}${ctrl.noRate ? ' sin-velocidad' : ''}`);
    if (log.length > 301) log.splice(1, 1);
    pre.textContent = log.slice(-6).join('\n');
  }, 1000));
}

// ---------- Cambios en la sala ----------
function onRoomChange() {
  const ms = members();
  // Si el anfitrión se ha ido, lo coge quien lleve más tiempo en la sala.
  if (mode() === 'host' && (!R.hostId || !ms[R.hostId])) {
    const oldest = Object.entries(ms).sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0))[0];
    if (oldest && oldest[0] === me) conn.claimHost(R.hostId || null);
  }
  if (R.hostId !== lastHostId) {
    if (lastHostId && mode() === 'host' && ms[R.hostId]) toast(R.hostId === me ? 'Ahora controlas tú la sala' : `Ahora controla ${nameOf(R.hostId)}`);
    lastHostId = R.hostId;
  }
  const nowHost = amHost();
  if (nowHost && !wasHost) { hostLast = null; userPaused = false; }
  if (!nowHost && wasHost) hostLast = null;
  wasHost = nowHost;
  renderMode();
  renderPeople();
}

function onPlayerState(st) {
  // Pausa a mano en modo anfitrión siendo invitado: se respeta hasta que pulse "Volver".
  if (st === 'paused' && mode() === 'host' && !amHost() && !document.hidden) {
    if (ctrl.ownPause) ctrl.ownPause = false;
    // Con el vídeo silenciado, las pausas suelen venir del navegador (ventana tapada, ahorro de energía), no del usuario.
    else if (roomPlaying() && !manual && !player.muted()) { userPaused = true; setNotice('Has pausado tu vídeo.', 'Volver a sincronizar', resync); }
  }
  if (st === 'playing') {
    $('tapOverlay').hidden = true;
    if (!joinedAligned) {
      joinedAligned = true;
      const now = serverNow();
      const others = Object.entries(members()).some(([id, m]) => id !== me && fresh(m, now) && m.playing);
      if (!isTwitch() && mode() === 'free' && others) { manual = { room: true, until: now + 20000 }; ctrl.release(); }
    }
    if (userPaused && mode() === 'host' && !amHost()) { userPaused = false; setNotice(''); }
    setTimeout(checkSound, 800);
  }
  // El anfitrión publica también en cada evento: en una pestaña de fondo los temporizadores van ralentizados.
  if (!isTwitch() && amHost() && !manual && R) hostTick(serverNow());
  if (st === 'offline') setNotice('El canal no está en directo ahora mismo. Se verá en cuanto empiece.');
  else if (isTwitch() && st === 'playing') setNotice('');
}

function onPlayerError(code) {
  const msgs = {
    2: 'El enlace del vídeo no es válido.',
    5: 'Este navegador no puede reproducir el vídeo.',
    100: 'El vídeo no existe o es privado.',
    101: 'El canal no permite ver este vídeo fuera de YouTube.',
    150: 'El canal no permite ver este vídeo fuera de YouTube.',
  };
  if (typeof code === 'string') {   // no se pudo descargar el reproductor
    setNotice(`No se ha podido conectar con ${src.kind === 'twitch' ? 'Twitch' : 'YouTube'}. Comprueba tu conexión y recarga la página.`);
    lastStatus = 'error';
    return;
  }
  setNotice(msgs[code] || `No se ha podido cargar el vídeo (error ${code}). Recarga la página.`);
  lastStatus = 'error';
}

function resync() {
  userPaused = false;
  setNotice('');
  player.play();
}

// Al volver a la pestaña o desbloquear el móvil: reanudar y, si el navegador no deja, pedir un toque.
let hiddenAt = 0;
function onVisibility() {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!player || !player.ready) return;
  const away = hiddenAt ? Date.now() - hiddenAt : 0;
  hiddenAt = 0;
  if (away < 2000) return;          // cambios de pestaña de un instante: no hay nada que arreglar
  userPaused = false;
  if (mode() === 'host' && !amHost() && !roomPlaying()) return;
  if (isTwitch()) { player.play(); return; }
  if (amHost()) {   // la sala ha seguido sin ti: vuelve al punto por el que va
    const now = serverNow();
    if (R.ref && R.ref.playing) { manual = { base: predict(R.ref.t, R.ref.at, true, now), at: now, until: now + 20000 }; ctrl.release(); }
    player.play();
    return;
  }
  const st = player.state();
  const wasStopped = st === 'paused' || st === 'ended' || st === 'unstarted' || st === 'cued';
  if (wasStopped) player.play();
  // En modo libre nadie te mueve, pero al volver de bloquear el móvil lo lógico es ponerte con los demás.
  if (wasStopped && mode() === 'free') {
    const now = serverNow();
    if (Object.entries(members()).some(([id, m]) => id !== me && fresh(m, now) && m.playing)) { manual = { room: true, until: now + 20000 }; ctrl.release(); }
  }
  setTimeout(() => { if (!document.hidden && !player.playing() && player.state() !== 'buffering') $('tapOverlay').hidden = false; }, 1500);
}
$('tapOverlay').onclick = () => {
  $('tapOverlay').hidden = true;
  userPaused = false;
  player.play();
  setTimeout(() => { if (!player.playing() && player.state() !== 'buffering') setNotice('Pulsa el botón de reproducir del vídeo. Se pondrá en el punto de los demás solo.'); }, 1200);
};

function checkSound() {
  if (!player || !player.ready) return;
  $('soundHint').hidden = !(player.playing() && player.muted());
}
$('unmuteBtn').onclick = () => {
  player.unmute();
  setTimeout(() => {
    if (player.muted()) $('soundHint').querySelector('span').textContent = 'Toca el icono del altavoz dentro del vídeo para activar el sonido.';
    else $('soundHint').hidden = true;
  }, 500);
};

let noticeAction = null;
function setNotice(text, actionLabel, action) {
  const el = $('notice');
  if (!text) { el.hidden = true; el.textContent = ''; return; }
  el.innerHTML = `<span>${esc(text)}</span>` + (actionLabel ? `<button class="btn-plain">${esc(actionLabel)}</button>` : '');
  noticeAction = action || null;
  if (actionLabel) el.querySelector('button').onclick = () => noticeAction && noticeAction();
  el.hidden = false;
}

// ---------- Controles ----------
function setupControls() {
  $('modeSeg').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const m = b.dataset.mode;
    if (m === mode()) return;
    manual = null;
    if (m === 'host') { hostLast = null; conn.setMode('host'); toast('Modo anfitrión: ahora controlas tú'); }
    else { conn.setMode('free'); toast('Modo libre: cada uno se ajusta a mano'); }
  };
  $('nudges').onclick = e => {
    const b = e.target.closest('button[data-d]'); if (!b) return;
    nudge(parseFloat(b.dataset.d));
  };
  $('gotoForm').onsubmit = e => {
    e.preventDefault();
    const t = parseTime($('gotoInput').value);
    if (t == null) { toast('Escribe el tiempo como 1:23:45, 23:45 o en segundos'); return; }
    goTo(t + fine);
    $('gotoInput').value = '';
    $('gotoInput').blur();
  };
  $('fineMinus').onclick = () => setFine(fine - 0.1);
  $('finePlus').onclick = () => setFine(fine + 0.1);
  $('goLiveBtn').onclick = () => { player.goLive(); toast('Volviendo al directo'); };
  $('people').onclick = e => {
    const b = e.target.closest('button[data-act]'); if (!b) return;
    const id = b.dataset.id;
    if (b.dataset.act === 'follow') {
      manual = { follow: id, until: serverNow() + 20000 };
      ctrl.release();
      toast(`Yendo con ${nameOf(id)}`);
    } else if (b.dataset.act === 'give') {
      conn.setHost(id);
    }
  };
}

function canControl() { return !isTwitch() && (mode() === 'free' || amHost()); }

function nudge(d) {
  if (!canControl() || !player.ready) return;
  const now = serverNow();
  goTo(currentAim(now) + d);
}
// Punto al que va mi vídeo: el objetivo manual en curso o, si no hay, donde está ahora.
function currentAim(now) {
  return manual && manual.base != null ? predict(manual.base, manual.at, true, now) : player.pos();
}

function goTo(t) {
  if (!canControl() || !player.ready) return;
  const now = serverNow();
  manual = { base: t, at: now, until: now + 12000 };
  ctrl.release();
  if (amHost()) { hostLast = { t: t - fine, at: now, playing: true }; conn.setRef(hostLast); }
  if (!player.playing()) player.play();
}

function setFine(v) {
  const old = fine;
  fine = Math.round(Math.max(-10, Math.min(10, v)) * 10) / 10;
  store.set('vj.fine', String(fine));
  updateFine();
  // Como invitado en modo anfitrión lo aplica la sincronización; en los demás casos muevo mi vídeo
  // lo mismo que el ajuste (el anfitrión republica la sala sin cambiarla: t − ajuste se mantiene).
  if (canControl() && player && player.ready && fine !== old) goTo(currentAim(serverNow()) + (fine - old));
}
function updateFine() { $('fineVal').textContent = fine === 0 ? '0,0 s' : formatDelta(fine); }

// ---------- Pintado ----------
function renderMode() {
  const m = mode();
  for (const b of $('modeSeg').querySelectorAll('button')) {
    const on = b.dataset.mode === m;
    b.classList.toggle('on', on); b.setAttribute('aria-checked', on);
  }
  const help = $('modeHelp');
  const showNudges = canControl();
  $('nudges').hidden = !showNudges;
  $('modeSeg').hidden = isTwitch();
  $('twitchBox').hidden = !isTwitch();
  document.querySelector('.fine').hidden = isTwitch();
  document.querySelector('.fine + .help').hidden = isTwitch();
  let html;
  if (isTwitch()) html = 'En Twitch cada uno ve su propio directo. Abajo tienes cuánto retraso lleva cada persona.';
  else if (m === 'host' && amHost()) html = 'Tú marcas el punto. Usa los botones o los controles del vídeo y los demás se ajustan solos.';
  else if (m === 'host') html = `Manda <b>${esc(nameOf(R.hostId))}</b>. Tu vídeo se ajusta solo. <button class="link" id="takeCtl">Tomar el control</button>`;
  else html = 'Cada uno se ajusta a mano. Pulsa «Ir con…» junto a un nombre para ponerte en su punto.';
  if (help.dataset.html !== html) {   // solo se repinta si cambia, para no perder clics
    help.innerHTML = html; help.dataset.html = html;
    if ($('takeCtl')) $('takeCtl').onclick = () => { conn.setHost(me); hostLast = null; };
  }
}

const STATUS_TEXT = {
  loading: 'Cargando…', starting: 'Arrancando…', buffering: 'Cargando vídeo…', waiting: 'Esperando al anfitrión…',
  'paused-room': 'En pausa: el anfitrión ha parado', 'user-paused': 'En pausa',
  error: 'No se puede reproducir',
  'tap-play': 'Pulsa reproducir en el vídeo. Después se pondrá en el punto de los demás solo.',
  ad: 'Anuncio de YouTube. Si sale «Saltar», púlsalo. Al acabar, te pondrás en el punto de los demás solo.',
  unreachable: 'No llegas al punto del anfitrión: tu vídeo aún no lo tiene. Pídele que retrase unos segundos.',
};

function renderClock() {
  if (!player || !R) return;
  const now = serverNow();
  const clockEl = $('clock'), sub = $('clockSub'), state = $('syncState');
  let cls = '', text = '';

  if (isTwitch()) {
    const lat = player.latency();
    clockEl.textContent = lat != null ? `${lat.toFixed(1).replace('.', ',')} s` : '--';
    sub.textContent = 'de retraso respecto al streamer';
    const rl = roomLatency(now);
    const others = Object.keys(members()).length > 1;
    if (lastStatus === 'error') { text = 'Sin reproductor'; cls = 'bad'; }
    else if (lat == null) { text = player.state() === 'offline' ? 'Canal sin directo' : 'Cargando…'; }
    else if (!others || rl == null) { text = 'Estás tú solo en la sala'; }
    else {
      const d = lat - rl;
      if (Math.abs(d) <= SYNC_OK) { text = 'Vas a la par que los demás'; cls = 'ok'; }
      else if (d > 0) { text = `Vas ${d.toFixed(1).replace('.', ',')} s por detrás. Pulsa «Ir al directo»`; cls = 'warn'; }
      else { text = `Vas ${(-d).toFixed(1).replace('.', ',')} s por delante`; cls = 'warn'; }
    }
    state.textContent = text; state.className = 'sync-state ' + cls;
    return;
  }

  if (player.inAd()) {
    clockEl.textContent = 'Anuncio'; sub.textContent = '';
    state.textContent = STATUS_TEXT.ad; state.className = 'sync-state';
    return;
  }
  const pos = player.pos();
  clockEl.textContent = player.ready ? formatTime(pos, 1) : '--:--';
  const c = player.clockMs();
  sub.textContent = c ? `emitido a las ${new Date(c).toLocaleTimeString('es-ES')}` : (player.ready && !player.isLive() ? 'del vídeo' : '');

  const rp = roomPos(now);
  const dev = rp != null && player.ready ? pos - fine - rp : null;
  const devText = d => (d >= 0 ? `Vas ${Math.abs(d).toFixed(1).replace('.', ',')} s por delante` : `Vas ${Math.abs(d).toFixed(1).replace('.', ',')} s por detrás`);
  const alone = Object.keys(members()).length <= 1;

  if (lastStatus === 'host') {
    text = alone ? 'Tú marcas el punto. Pasa el enlace a los demás.' : 'Tú marcas el punto'; cls = 'ok';
  } else if (lastStatus === 'free') {
    if (alone || dev == null) text = 'Modo libre';
    else if (Math.abs(dev) <= SYNC_OK) { text = 'Sincronizado con la sala'; cls = 'ok'; }
    else { text = devText(dev) + ' de la sala'; cls = 'warn'; }
  } else if (lastStatus === 'ok' || lastStatus === 'adjusting') {
    if (dev != null && Math.abs(dev) <= SYNC_OK) { text = `Sincronizado (${formatDelta(dev, 2)})`; cls = 'ok'; }
    else if (dev != null) { text = `Ajustando… ${devText(dev).toLowerCase()}`; cls = 'warn'; }
    else text = 'Ajustando…';
  } else {
    text = STATUS_TEXT[lastStatus] || '';
    if (lastStatus === 'unreachable' || lastStatus === 'error') cls = 'bad';
  }
  state.textContent = text; state.className = 'sync-state ' + cls;
}

const personEls = new Map();
let peopleSeen = false; // tras la primera lista, las personas nuevas se anuncian
function renderPeople() {
  if (!R) return;
  const now = serverNow();
  const ms = members();
  const ul = $('people');
  const rp = roomPos(now);
  const rl = isTwitch() ? roomLatency(now) : null;
  const ids = Object.keys(ms).sort((a, b) => (a === me ? -1 : b === me ? 1 : (ms[a].joinedAt || 0) - (ms[b].joinedAt || 0)));

  for (const [id, li] of personEls) if (!ms[id]) { li.remove(); personEls.delete(id); }
  ids.forEach((id, i) => {
    const m = ms[id];
    let li = personEls.get(id);
    if (!li) {
      li = document.createElement('li');
      li.innerHTML = '<span class="dot"></span><div class="who"><span class="name"></span><span class="meta"></span></div><span class="act"></span>';
      personEls.set(id, li);
      if (peopleSeen) {
        fx.pop(li, { y: 6, scale: 0.96 });
        if (id !== me) toast(`${m.name} ha entrado`);
      }
    }
    if (ul.children[i] !== li) ul.insertBefore(li, ul.children[i] || null);

    const isMe = id === me, isHost = mode() === 'host' && R.hostId === id;
    li.querySelector('.name').textContent = m.name + (isMe ? ' (tú)' : '');
    let meta = '', dot = 'idle';
    if (!isMe && !fresh(m, now)) { meta = 'Sin señal'; }
    else if (isTwitch()) {
      const lat = isMe ? player.latency() : m.lat;
      if (lat == null) meta = 'Cargando…';
      else {
        const d = rl != null ? lat - rl : 0;
        meta = `${lat.toFixed(1).replace('.', ',')} s de retraso` + (Math.abs(d) > SYNC_OK ? ` · ${formatDelta(d)}` : '');
        dot = Math.abs(d) <= SYNC_OK ? 'ok' : Math.abs(d) <= 2 ? 'warn' : 'bad';
      }
    } else {
      const playing = isMe ? player.playing() : m.playing;
      const p = isMe ? player.pos() - fine : memberRoomPos(m, now);
      if (isMe ? player.inAd() : m.status === 'ad') meta = 'Viendo un anuncio';
      else if (p == null || (isMe && !player.ready)) meta = 'Cargando…';
      else {
        const d = rp != null ? p - rp : 0;
        const pt = formatTime(p + (isMe ? fine : m.fine || 0));
        const loading = isMe ? player.state() === 'buffering' : m.status === 'buffering';
        if (!playing) { meta = `${pt} · ${loading ? 'cargando' : 'en pausa'}`; dot = 'idle'; }
        else if (isHost) { meta = `${pt} · marca el punto`; dot = 'ok'; }
        else if (Math.abs(d) <= SYNC_OK) { meta = `${pt} · sincronizado`; dot = 'ok'; }
        else { meta = `${pt} · ${formatDelta(d)}`; dot = Math.abs(d) <= 2 ? 'warn' : 'bad'; }
      }
    }
    if (isHost) meta = 'Anfitrión · ' + meta;
    li.querySelector('.meta').textContent = meta;
    const dotEl = li.querySelector('.dot');
    if (dotEl.className !== 'dot ' + dot) { dotEl.className = 'dot ' + dot; if (peopleSeen) fx.ping(dotEl); }

    let act = '';
    if (!isMe && !isTwitch() && mode() === 'free' && fresh(m, now) && m.playing) act = `<button class="btn-plain" data-act="follow" data-id="${id}">Ir con ${esc(m.name)}</button>`;
    else if (!isMe && amHost()) act = `<button class="btn-plain" data-act="give" data-id="${id}">Ceder el control</button>`;
    const actEl = li.querySelector('.act');
    if (actEl.dataset.html !== act) { actEl.innerHTML = act; actEl.dataset.html = act; }
  });
  if (ids.length) peopleSeen = true;
}
