// Prueba: compartir pantalla directamente entre navegadores (WebRTC). Firebase solo sirve para presentarse.
// Quien comparte envía una copia del vídeo a cada persona.
import { initDb, newRoomId } from './room.js';
import { getDatabase, ref, set, push, remove, onValue, onChildAdded, onChildRemoved, onDisconnect }
  from 'https://www.gstatic.com/firebasejs/13.5.0/firebase-database.js';

const $ = id => document.getElementById(id);
const say = (text, cls = '') => { $('status').textContent = text; $('status').className = 'sync-state ' + cls; };
const RTC = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const params = new URLSearchParams(location.search);
const roomId = (params.get('p') || '').replace(/[^a-z0-9]/g, '');

window.__vjOk = true;
if (!initDb()) say('Falta configurar la base de datos', 'bad');
else (roomId ? viewer : host)();

const node = path => ref(getDatabase(), path);

// Música y juegos necesitan estéreo y más calidad de la que WebRTC usa por defecto (pensada para voz).
const betterAudio = sdp => sdp.replace(/(a=fmtp:\d+ .*useinbandfec=1)/g, '$1;stereo=1;sprop-stereo=1;maxaveragebitrate=256000');

// Las direcciones de red pueden llegar antes que la descripción: se guardan hasta entonces.
function iceQueue(pc) {
  const pending = [];
  return {
    add: c => (pc.remoteDescription ? pc.addIceCandidate(c).catch(() => {}) : pending.push(c)),
    flush: () => pending.splice(0).forEach(c => pc.addIceCandidate(c).catch(() => {})),
  };
}

// ---------- Quien comparte ----------
function host() {
  $('hostBox').hidden = false;
  if (!navigator.mediaDevices?.getDisplayMedia) {
    $('hostBox').hidden = true;
    say('Este dispositivo no puede compartir pantalla. Hazlo desde un ordenador.', 'warn');
    return;
  }
  $('shareBtn').onclick = async () => {
    const [h, fps, mbps] = $('quality').value.split(',').map(Number);
    let stream;
    try {
      stream = LOCAL && params.has('demo') ? demoStream() : await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: h * 16 / 9 }, height: { ideal: h }, frameRate: { ideal: fps } },
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        systemAudio: 'include',
      });
    } catch { return say('No se ha compartido nada', 'warn'); }
    start(stream, mbps * 1e6);
  };
}

function start(stream, maxBitrate) {
  const id = newRoomId(), base = `screens/${id}`, peers = new Map();
  $('video').srcObject = stream;
  $('shareBtn').textContent = 'Dejar de compartir';
  $('quality').disabled = true;
  const stop = async () => {
    stream.getTracks().forEach(t => t.stop());
    peers.forEach(p => p.close());
    await remove(node(base)).catch(() => {});
    location.reload();
  };
  $('shareBtn').onclick = stop;
  stream.getVideoTracks()[0].addEventListener('ended', stop);   // botón «Dejar de compartir» del navegador

  const link = `${location.origin}${location.pathname}?p=${id}${params.has('emu') ? '&emu' : ''}`;
  $('copyBtn').hidden = false;
  $('copyBtn').dataset.link = link;
  $('copyBtn').onclick = () => navigator.clipboard.writeText(link).then(() => say('Enlace copiado', 'ok'), () => prompt('Copia este enlace:', link));

  const audio = stream.getAudioTracks().length;
  const count = () => say(`Compartiendo${audio ? '' : ' SIN SONIDO (marca «compartir audio» al elegir)'} · ${peers.size} viendo`, audio ? 'ok' : 'warn');
  set(node(`${base}/live`), true);
  onDisconnect(node(base)).remove();
  count();

  onChildAdded(node(`${base}/viewers`), async snap => {
    const vid = snap.key, path = `${base}/viewers/${vid}`;
    const pc = new RTCPeerConnection(RTC), ice = iceQueue(pc);
    peers.set(vid, pc); count();
    for (const track of stream.getTracks()) {
      if (track.kind === 'video') track.contentHint = 'motion';
      const sender = pc.addTrack(track, stream);
      const p = sender.getParameters();
      p.encodings = p.encodings?.length ? p.encodings : [{}];
      p.encodings[0].maxBitrate = track.kind === 'video' ? maxBitrate : 256000;
      sender.setParameters(p).catch(() => {});
    }
    pc.onicecandidate = e => e.candidate && push(node(`${path}/fromHost`), e.candidate.toJSON());
    onChildAdded(node(`${path}/fromViewer`), c => ice.add(c.val()));
    onValue(node(`${path}/answer`), async s => {
      if (!s.val() || pc.signalingState !== 'have-local-offer') return;
      await pc.setRemoteDescription({ type: 'answer', sdp: betterAudio(s.val()) });
      ice.flush();
    });
    await pc.setLocalDescription(await pc.createOffer());
    await set(node(`${path}/offer`), pc.localDescription.sdp);
  });
  onChildRemoved(node(`${base}/viewers`), snap => { peers.get(snap.key)?.close(); peers.delete(snap.key); count(); });
  window.__screen = { peers, link };
}

// Fuente de prueba (solo en local): un reloj dibujado y un pitido, para probar sin elegir pantalla.
function demoStream() {
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
  const g = c.getContext('2d');
  setInterval(() => {
    g.fillStyle = '#10151f'; g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#fff'; g.font = '160px sans-serif'; g.textAlign = 'center';
    g.fillText(new Date().toISOString().slice(11, 22), 960, 560);
    g.fillStyle = '#3ab0ff'; g.fillRect((Date.now() / 3) % 1920, 700, 120, 120);
  }, 16);
  const ac = new AudioContext(), osc = ac.createOscillator(), level = ac.createGain(), out = ac.createMediaStreamDestination();
  level.gain.value = 0.05; osc.connect(level).connect(out); osc.start();
  return new MediaStream([...c.captureStream(60).getVideoTracks(), ...out.stream.getAudioTracks()]);
}

// ---------- Quien mira ----------
function viewer() {
  $('joinBox').hidden = false;
  $('joinBox').onsubmit = e => {
    e.preventDefault();
    $('joinBox').hidden = true;
    watch($('name').value.trim());
  };
}

function watch(name) {
  const base = `screens/${roomId}`, vid = 'c' + Math.random().toString(36).slice(2, 10), path = `${base}/viewers/${vid}`;
  // El audio pasa por un amplificador (hasta 500 %) y un limitador para que no sature.
  // iPhone: sin esto, el interruptor de silencio apaga el audio amplificado.
  if (navigator.audioSession) navigator.audioSession.type = 'playback';
  const ac = new AudioContext(); ac.resume();
  const gain = ac.createGain(), limiter = ac.createDynamicsCompressor(), meter = ac.createAnalyser();
  limiter.threshold.value = -3; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = 0.003; limiter.release.value = 0.2;
  gain.connect(limiter).connect(meter).connect(ac.destination);
  const video = $('video');
  $('vol').oninput = () => { gain.gain.value = $('vol').value / 100; $('volOut').textContent = `${$('vol').value} %`; ac.resume(); };
  $('fullBtn').onclick = () => (video.requestFullscreen ? video.requestFullscreen() : video.webkitEnterFullscreen?.());

  say('Conectando…');
  const pc = new RTCPeerConnection(RTC), ice = iceQueue(pc);
  let source;
  pc.ontrack = e => {
    const stream = e.streams[0];
    if (video.srcObject !== stream) video.srcObject = stream;
    video.play().catch(() => {});
    if (e.track.kind === 'audio' && !source) { source = ac.createMediaStreamSource(new MediaStream([e.track])); source.connect(gain); }
    $('volBox').hidden = false;
  };
  pc.onicecandidate = e => e.candidate && push(node(`${path}/fromViewer`), e.candidate.toJSON());
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') say('Viendo en directo', 'ok');
    if (pc.connectionState === 'failed') say('No se ha podido conectar: alguna de las dos redes bloquea la conexión directa', 'bad');
    if (pc.connectionState === 'disconnected') say('Se ha cortado la conexión…', 'warn');
  };

  onValue(node(`${base}/live`), s => { if (!s.val()) { say('Ahora mismo no se está compartiendo nada', 'warn'); pc.close(); } });
  set(node(`${path}/name`), name);
  onDisconnect(node(path)).remove();
  onChildAdded(node(`${path}/fromHost`), c => ice.add(c.val()));
  onValue(node(`${path}/offer`), async s => {
    if (!s.val() || pc.remoteDescription) return;
    await pc.setRemoteDescription({ type: 'offer', sdp: s.val() });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription({ type: 'answer', sdp: betterAudio(answer.sdp) });
    ice.flush();
    await set(node(`${path}/answer`), pc.localDescription.sdp);
  });

  // Cifras reales de lo que llega, para poder comparar con Discord.
  let lastBytes = 0, lastAt = 0, info = {};
  setInterval(async () => {
    const stats = await pc.getStats();
    stats.forEach(r => {
      if (r.type !== 'inbound-rtp' || r.kind !== 'video') return;
      const mbps = lastAt ? (r.bytesReceived - lastBytes) * 8 / (r.timestamp - lastAt) / 1000 : 0;
      lastBytes = r.bytesReceived; lastAt = r.timestamp;
      info = { w: r.frameWidth, h: r.frameHeight, fps: r.framesPerSecond || 0, mbps };
    });
    if (info.w) $('stats').textContent = `${info.w}×${info.h} · ${info.fps} fps · ${info.mbps.toFixed(1).replace('.', ',')} Mbps`;
  }, 1000);

  // Para las pruebas: nivel de audio que sale de verdad por los altavoces.
  window.__screen = { pc, ac, info: () => info, level: () => { const d = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); } };
}
