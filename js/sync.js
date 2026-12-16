// Lógica de sincronización (sin interfaz ni red).
// Medido con un directo real: getCurrentTime() es comparable entre navegadores; seekTo() se queda
// corto ~0,14 s de media (se compensa y se aprende); cambiar la velocidad (0,8–1,25×) corrige sin cortes.

export const SYNC_OK = 0.5;      // por debajo de esto se considera "sincronizado"
const FAST = 0.6;                 // desfase a partir del cual se usa la velocidad fuerte
const SEEK_NO_RATE = 1.0;         // si cambiar la velocidad no hace efecto, se salta a partir de aquí
const PROBE_MS = 4000;            // cuánto se observa la velocidad para saber si hace efecto

// En móvil cada salto se nota más (el vídeo tarda en cargar), así que se salta menos.
// La lectura de la posición en iPhone es estable (±0,01 s medido), así que la velocidad puede afinar.
export const PROFILES = {
  desktop: {
    seekAbove: 1.5,      // desfase a partir del cual se salta en vez de acelerar
    startFine: 0.12,     // desfase a partir del cual se empieza a corregir con velocidad
    stopFine: 0.04,      // se deja de corregir al bajar de aquí
    cooldown: 2500, checkAfter: 2200, leadGain: 0.9, leadMax: 12,
    samples: 1,          // medidas que se promedian (mediana)
    hostDrift: 0.15,     // cuánto se tiene que mover el anfitrión para republicar la sala
  },
  mobile: {
    seekAbove: 2.5, startFine: 0.15, stopFine: 0.06,
    cooldown: 4000, checkAfter: 3000, leadGain: 0.5, leadMax: 6,
    samples: 3, hostDrift: 0.4,
  },
};

export function predict(t, at, playing, now) {
  return playing ? t + (now - at) / 1000 : t;
}

export function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export class Controller {
  constructor(player, profile = PROFILES.desktop) {
    this.player = player;
    this.cfg = profile;
    this.errs = [];          // últimas medidas del desfase
    this.probe = null;       // comprobación de que la velocidad hace efecto
    this.rateFails = 0;
    this.noRate = !!player.noRate;
    this.lead = 0.15;        // cuánto adelantar el salto para compensar lo que tarda en cargar
    this.cooldownUntil = 0;
    this.check = null;       // revisión del salto para aprender el adelanto
    this.seeks = [];         // instantes de los últimos saltos
    this.giveUpUntil = 0;
    this.correcting = false;
    this.ownPause = false;   // la pausa la ha provocado la sincronización, no el usuario
    this.lastErr = null;
  }

  release() {
    this.correcting = false;
    this.probe = null;
    this.errs = [];
    this.player.setRate(1);
    this.lastErr = null;
  }

  // Algunos reproductores aceptan la orden de cambiar la velocidad pero no la aplican.
  probeRate(err, rate, now) {
    if (!this.probe || this.probe.rate !== rate) { this.probe = { err, rate, at: now }; return; }
    if (now - this.probe.at < PROBE_MS) return;
    const expected = (rate - 1) * (now - this.probe.at) / 1000;
    this.rateFails = (err - this.probe.err) / expected < 0.3 ? this.rateFails + 1 : 0;
    this.probe = { err, rate, at: now };
    if (this.rateFails >= 2) { this.noRate = true; this.player.setRate(1); }
  }

  // Un paso del bucle. target = posición deseada (s), shouldPlay = si la sala está reproduciendo.
  // Devuelve: 'ok' | 'adjusting' | 'buffering' | 'loading' | 'paused-room' | 'starting' | 'unreachable'
  step(target, shouldPlay, now) {
    const p = this.player;
    if (!p.ready) return 'loading';
    const st = p.state();
    const pos = p.pos();
    const err = pos - target;
    this.lastErr = err;

    if (!shouldPlay) {
      p.setRate(1); this.correcting = false;
      if (st === 'playing' || st === 'buffering') { this.ownPause = true; p.pause(); }
      if (Math.abs(err) > 0.08 && now > this.cooldownUntil && st !== 'buffering') { p.seek(target); this.cooldownUntil = now + 1500; }
      return 'paused-room';
    }
    if (st === 'paused' || st === 'ended' || st === 'unstarted' || st === 'cued') { p.play(); return 'starting'; }
    if (st === 'buffering') {
      this.probe = null; this.errs = [];
      // El salto aún está cargando: se evalúa un poco después de que vuelva a reproducir.
      if (this.check) this.check = Math.max(this.check, now + 1000);
      return 'buffering';
    }

    // Aprende el adelanto del salto a partir del resultado del anterior.
    if (this.check && now >= this.check) {
      // Si la conexión es lenta el salto tarda segundos en cargar y se queda atrás: se salta más adelante la próxima vez.
      if (Math.abs(err) < 15) this.lead = Math.min(this.cfg.leadMax, Math.max(0, this.lead - err * this.cfg.leadGain));
      this.check = null;
    }
    if (now < this.cooldownUntil) return 'adjusting';

    this.errs.push(err);
    while (this.errs.length > this.cfg.samples) this.errs.shift();
    const smooth = median(this.errs);
    const a = Math.abs(smooth);
    const seekAbove = this.noRate ? SEEK_NO_RATE : this.cfg.seekAbove;
    if (a > seekAbove && now > this.giveUpUntil) {
      this.seeks = this.seeks.filter(t => now - t < 45000);
      if (this.seeks.length >= 4) {
        // Tres saltos seguidos sin llegar: probablemente el punto no está disponible para este reproductor.
        this.giveUpUntil = now + 15000; this.seeks = [];
        p.setRate(1);
        return 'unreachable';
      }
      this.seeks.push(now);
      p.setRate(1);
      p.seek(target + this.lead);
      this.cooldownUntil = now + this.cfg.cooldown;
      this.check = now + this.cfg.checkAfter;
      this.correcting = false;
      this.probe = null; this.errs = [];
      return 'adjusting';
    }
    if (now < this.giveUpUntil && a > seekAbove) { p.setRate(1); return 'unreachable'; }

    if (!this.noRate && (a > this.cfg.startFine || (this.correcting && a > this.cfg.stopFine))) {
      this.correcting = true;
      const ahead = smooth > 0;
      const rate = a > FAST ? (ahead ? 0.8 : 1.25) : (ahead ? 0.9 : 1.1);
      p.setRate(rate);
      this.probeRate(err, rate, now);
      return a <= SYNC_OK ? 'ok' : 'adjusting';
    }
    this.correcting = false;
    this.probe = null;
    p.setRate(1);
    if (this.noRate && a > SYNC_OK) return 'adjusting';
    this.seeks = [];
    return 'ok';
  }
}

// "1:23:45", "83:10", "95" o "1:02:03.5" → segundos.
export function parseTime(s) {
  s = (s || '').trim().replace(',', '.');
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) return null;
  return s.split(':').reduce((acc, part) => acc * 60 + parseFloat(part), 0);
}

export function formatTime(t, decimals = 0) {
  if (t == null || !isFinite(t)) return '--:--';
  const neg = t < 0; t = Math.abs(t);
  const f = 10 ** decimals;
  t = Math.floor(t * f) / f;
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const ss = decimals ? s.toFixed(decimals).padStart(3 + decimals, '0') : String(Math.floor(s)).padStart(2, '0');
  const body = h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  return (neg ? '−' : '') + body.replace('.', ',');
}

export function formatDelta(d, digits = 1) {
  const v = Math.abs(d).toFixed(digits).replace('.', ',');
  if (Number(Math.abs(d).toFixed(digits)) === 0) return `${v} s`;   // sin "−0,00"
  return `${d >= 0 ? '+' : '−'}${v} s`;
}
