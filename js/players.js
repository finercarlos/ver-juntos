// Envoltorios de los reproductores oficiales con una interfaz común.
// YouTube permite sincronizar (posición comparable + seekTo + velocidad).
// Twitch solo informa de la latencia respecto al streamer y permite volver al directo.

function loadScript(src, ready) {
  return new Promise((resolve, reject) => {
    if (ready()) return resolve();
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onerror = () => reject(new Error('No se pudo cargar ' + src));
    s.onload = () => { if (!src.includes('iframe_api')) resolve(); };
    document.head.appendChild(s);
    if (src.includes('iframe_api')) {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev && prev(); resolve(); };
    }
  });
}

const YT_STATE = { '-1': 'unstarted', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'cued' };

export class YouTubePlayer {
  constructor(el, videoId, { onReady, onState, onError } = {}) {
    this.kind = 'youtube';
    this.canSeek = true;
    this.ready = false;
    this._rate = 1;
    loadScript('https://www.youtube.com/iframe_api', () => window.YT && window.YT.Player)
      .then(() => {
        this.p = new YT.Player(el, {
          videoId,
          width: '100%', height: '100%',
          playerVars: { autoplay: 1, mute: 1, playsinline: 1, rel: 0 },
          events: {
            onReady: () => { this.ready = true; this.p.playVideo(); onReady && onReady(); },
            onStateChange: e => onState && onState(YT_STATE[e.data] || 'unknown'),
            onError: e => onError && onError(e.data),
          },
        });
      })
      .catch(err => onError && onError(err.message));
  }
  pos() { return this.ready ? this.p.getCurrentTime() || 0 : 0; }
  // Hora real (ms) a la que se emitió el fotograma que se ve, si YouTube la da.
  clockMs() {
    if (!this.ready || !this.p.getMediaReferenceTime) return null;
    try { const v = this.p.getMediaReferenceTime(); return v > 1e9 ? v * 1000 : null; } catch { return null; }
  }
  state() { return this.ready ? (YT_STATE[this.p.getPlayerState()] || 'unknown') : 'unstarted'; }
  playing() { return this.state() === 'playing'; }
  // Durante un anuncio YouTube da estado «sin empezar» pero el tiempo avanza (es el del anuncio).
  inAd() { return this.ready && this.p.getPlayerState() === -1 && this.pos() > 0; }
  isLive() { try { return !!this.p.getVideoData().isLive; } catch { return false; } }
  title() { try { return this.p.getVideoData().title || ''; } catch { return ''; } }
  play() { this.ready && this.p.playVideo(); }
  pause() { this.ready && this.p.pauseVideo(); }
  seek(t) { this.ready && this.p.seekTo(Math.max(0, t), true); }
  setRate(r) { if (this.ready && r !== this._rate) { this._rate = r; this.p.setPlaybackRate(r); } }
  rate() { return this._rate; }
  realRate() { try { return this.p.getPlaybackRate(); } catch { return null; } }
  muted() { return this.ready ? this.p.isMuted() : true; }
  unmute() { if (this.ready) { this.p.unMute(); if (this.p.getVolume() === 0) this.p.setVolume(50); } }
  latency() { return null; }
  destroy() { this.ready = false; try { this.p.destroy(); } catch {} }
}

export class TwitchPlayer {
  // `id` es el canal (directo) o «v:123456» (vídeo grabado, que sí permite elegir el segundo).
  constructor(el, id, { onReady, onState, onError } = {}) {
    this.kind = 'twitch';
    this.el = typeof el === 'string' ? document.getElementById(el) : el;
    this.vod = id.startsWith('v:');
    this.canSeek = this.vod;
    this.noRate = true;       // el reproductor de Twitch no deja cambiar la velocidad
    this.started = !this.vod; // en móvil un vídeo grabado no arranca hasta que se toca
    const channel = this.vod ? undefined : id;
    this.ready = false;
    this.channel = channel;
    this._state = 'unstarted';
    loadScript('https://player.twitch.tv/js/embed/v1.js', () => window.Twitch && window.Twitch.Player)
      .then(() => {
        this.p = new Twitch.Player(el, {
          ...(this.vod ? { video: id.slice(2) } : { channel }),
          width: '100%', height: '100%', parent: [location.hostname], autoplay: true, muted: true,
        });
        const P = Twitch.Player;
        this.p.addEventListener(P.READY, () => {
          this.ready = true;
          if (this.vod) this._poll = setInterval(() => this.pos(), 100);   // para pillar cada actualización en cuanto llega
          onReady && onReady();
        });
        const set = s => () => { this._state = s; onState && onState(s); };
        this.p.addEventListener(P.PLAYING, set('playing'));
        this.p.addEventListener(P.PAUSE, set('paused'));
        this.p.addEventListener(P.OFFLINE, set('offline'));
        this.p.addEventListener(P.ENDED, set('ended'));
        this.p.addEventListener(P.ONLINE, () => onState && onState(this._state));
      })
      .catch(err => onError && onError(err.message));
  }
  // Twitch solo actualiza la posición una vez por segundo: entre medias se calcula con el reloj.
  pos() {
    if (!this.vod) return null;
    if (!this.ready) return 0;
    const raw = this.p.getCurrentTime() || 0, now = performance.now();
    if (raw > 0.8) this.started = true;
    if (raw !== this._raw || this.p.isPaused()) { this._raw = raw; this._rawAt = now; }
    return raw + Math.min(1.2, (now - this._rawAt) / 1000);
  }
  clockMs() { return null; }
  state() { if (!this.ready) return 'unstarted'; return this.p.isPaused() ? (this._state === 'offline' ? 'offline' : 'paused') : 'playing'; }
  playing() { return this.state() === 'playing'; }
  inAd() { return false; }
  isLive() { return !this.vod; }
  title() { return ''; }
  play() { this.ready && this.p.play(); }
  pause() { this.ready && this.p.pause(); }
  seek(t) { if (this.vod && this.ready) this.p.seek(Math.max(0, t)); }
  setRate() {}
  rate() { return 1; }
  realRate() { return 1; }
  muted() { return this.ready ? this.p.getMuted() : true; }
  unmute() { if (this.ready) { this.p.setMuted(false); if (this.p.getVolume() === 0) this.p.setVolume(0.5); } }
  // Segundos de retraso respecto a lo que emite el streamer.
  latency() {
    if (!this.ready) return null;
    try { const v = this.p.getPlaybackStats().hlsLatencyBroadcaster; return v > 0 ? v : null; } catch { return null; }
  }
  destroy() {   // Twitch no tiene «destroy»: se pausa y se quita su marco
    clearInterval(this._poll);
    try { this.p.pause(); } catch {}
    this.ready = false; this.el.replaceChildren();
  }
  goLive() { if (this.ready) { this.p.setChannel(this.channel); this.p.play(); } }
}
