// Acceso a la sala en Firebase Realtime Database.
// Estructura: rooms/{id} = { source, createdAt, mode, hostId, ref, members/{clientId} }
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js';
import {
  getDatabase, connectDatabaseEmulator, ref, get, set, update, onValue, onDisconnect,
  serverTimestamp, runTransaction,
} from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);

export function isConfigured() {
  return !!firebaseConfig.databaseURL && !firebaseConfig.databaseURL.includes('TU-PROYECTO');
}
// En local, si no hay proyecto configurado (o con ?emu), se usa el emulador de Firebase.
export function usingEmulator() {
  return LOCAL && (!isConfigured() || new URLSearchParams(location.search).has('emu'));
}

let db = null;
let offset = 0;
let connected = false;
const connectedListeners = new Set();

export function initDb() {
  if (db) return true;
  const emu = usingEmulator();
  if (!emu && !isConfigured()) return false;
  const cfg = emu
    ? { projectId: 'demo-ver-juntos', databaseURL: 'http://127.0.0.1:9000/?ns=demo-ver-juntos-default-rtdb' }
    : firebaseConfig;
  db = getDatabase(initializeApp(cfg));
  if (emu) connectDatabaseEmulator(db, '127.0.0.1', 9000);
  onValue(ref(db, '.info/serverTimeOffset'), s => { offset = s.val() || 0; });
  onValue(ref(db, '.info/connected'), s => { connected = !!s.val(); connectedListeners.forEach(fn => fn(connected)); });
  return true;
}

// Hora del servidor en ms: el reloj común para todos los dispositivos.
export const serverNow = () => Date.now() + offset;
export const onConnectedChange = fn => { connectedListeners.add(fn); if (connected) fn(true); };

export function newRoomId() {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, b => abc[b % abc.length]).join('');
}

export async function createRoom(id, source, hostId) {
  await set(ref(db, `rooms/${id}`), {
    source, createdAt: serverTimestamp(),
    // Solo el directo de Twitch se queda en libre: un vídeo grabado (id «v:…») sí se puede sincronizar.
    mode: source.kind === 'twitch' && !source.id.startsWith('v:') ? 'free' : 'host',
    hostId,
  });
}

export async function getRoomSource(id) {
  const s = await get(ref(db, `rooms/${id}/source`));
  return s.exists() ? s.val() : null;
}

export class RoomConn {
  constructor(id, me) {
    this.id = id;
    this.me = me;
    this.base = `rooms/${id}`;
    this.member = null;
  }
  // Se apunta como miembro y se borra solo al desconectarse. Al reconectar se vuelve a apuntar.
  join(member) {
    this.member = member;
    const mref = ref(db, `${this.base}/members/${this.me}`);
    onConnectedChange(async ok => {
      if (!ok || !this.member) return;
      await onDisconnect(mref).remove();
      await set(mref, { ...this.member, joinedAt: this.member.joinedAt || serverTimestamp() });
    });
  }
  leave() { this.member = null; }
  watch(cb) { return onValue(ref(db, this.base), s => cb(s.val())); }
  updateMe(patch) {
    if (!this.member) return Promise.resolve();
    Object.assign(this.member, patch);
    return update(ref(db, `${this.base}/members/${this.me}`), patch).catch(() => {});
  }
  setRef(r) { return set(ref(db, `${this.base}/ref`), { ...r, by: this.me }).catch(() => {}); }
  setMode(mode) {
    const patch = { mode };
    if (mode === 'host') patch.hostId = this.me;
    return update(ref(db, this.base), patch).catch(() => {});
  }
  setHost(id) { return update(ref(db, this.base), { hostId: id }).catch(() => {}); }
  // Reclama el control solo si sigue en manos de quien se fue (evita que dos lo cojan a la vez).
  claimHost(expected) {
    return runTransaction(ref(db, `${this.base}/hostId`), cur => ((cur || null) === (expected || null) ? this.me : undefined))
      .catch(() => {});
  }
}
