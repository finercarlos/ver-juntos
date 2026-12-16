// Interpreta el enlace que pega el usuario. Devuelve { kind, id } o lanza un Error con un mensaje para mostrar.
const YT_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com'];
const TW_HOSTS = ['twitch.tv', 'www.twitch.tv', 'm.twitch.tv'];
const TW_RESERVED = new Set(['videos', 'directory', 'settings', 'search', 'p', 'downloads', 'jobs', 'turbo', 'subscriptions', 'inventory', 'wallet', 'drops']);
const YT_ID = /^[\w-]{11}$/;

// Un vídeo grabado de Twitch se guarda como kind «twitch» con id «v:123456» (los canales no pueden llevar «:»).
export const isTwitchVod = src => !!src && src.kind === 'twitch' && src.id.startsWith('v:');

export function parseSource(raw) {
  let s = (raw || '').trim();
  if (!s) throw new Error('Pega el enlace del directo o del vídeo.');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new Error('Eso no parece un enlace. Cópialo de la barra de direcciones de YouTube o Twitch.'); }
  const host = u.hostname.toLowerCase();
  const parts = u.pathname.split('/').filter(Boolean);

  if (host === 'youtu.be' && YT_ID.test(parts[0] || '')) return { kind: 'youtube', id: parts[0] };
  if (YT_HOSTS.includes(host)) {
    const v = u.searchParams.get('v');
    if (v && YT_ID.test(v)) return { kind: 'youtube', id: v };
    if (['live', 'embed', 'shorts', 'v'].includes(parts[0]) && YT_ID.test(parts[1] || '')) return { kind: 'youtube', id: parts[1] };
    if (parts.some(p => p.startsWith('@')) || parts[0] === 'channel' || parts[0] === 'c')
      throw new Error('Ese es el enlace de un canal. Abre el directo y copia el enlace del vídeo (el que lleva «watch?v=» o «/live/»).');
    throw new Error('No encuentro el vídeo en ese enlace de YouTube. Abre el directo y copia el enlace de la barra de direcciones.');
  }
  if (TW_HOSTS.includes(host)) {
    const ch = (parts[0] || '').toLowerCase();
    const vod = parts[0] === 'videos' ? parts[1] : ['video', 'v'].includes(parts[1]) ? parts[2] : null;
    if (/^\d{1,20}$/.test(vod || '')) return { kind: 'twitch', id: `v:${vod}` };
    if (/^[a-z0-9_]{3,25}$/.test(ch) && !TW_RESERVED.has(ch)) return { kind: 'twitch', id: ch };
    throw new Error('No encuentro el canal en ese enlace de Twitch. Debe ser como twitch.tv/nombre-del-canal.');
  }
  throw new Error('Solo funcionan enlaces de YouTube o de Twitch.');
}

export function sourceLabel(src) {
  if (!src) return '';
  if (isTwitchVod(src)) return 'un vídeo grabado de Twitch';
  return src.kind === 'twitch' ? `el canal de Twitch «${src.id}»` : 'un vídeo de YouTube';
}
