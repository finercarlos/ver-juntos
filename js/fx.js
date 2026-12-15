// Movimiento de la interfaz con Motion (motion.dev), cargado aparte.
// Si Motion no carga o el sistema pide «reducir movimiento», no se anima nada
// y la página funciona igual que antes.

const MOTION_URL = 'https://cdn.jsdelivr.net/npm/motion@15.0.2/+esm';
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
let M = null;
const ready = import(MOTION_URL).then(m => (M = m)).catch(() => null);

const on = () => !!M && !reduced.matches;

// Anima `el` con muelle y, al terminar, devuelve el control al CSS.
function run(el, keyframes, opts = {}) {
  if (!el || !on()) return Promise.resolve();
  const { keep, ...rest } = opts;
  try {
    const a = M.animate(el, keyframes, { type: 'spring', bounce: 0.35, duration: 0.5, ...rest });
    return Promise.resolve(a && (a.finished || a)).then(() => {
      // Motion deja el valor final escrito en el elemento: se quita para que mande el CSS.
      if (!keep) requestAnimationFrame(() => { el.style.transform = ''; el.style.opacity = ''; });
    }, () => {});
  } catch (e) { return Promise.resolve(); }
}

export const fx = {
  ready,
  // Aparece con un pequeño rebote (avisos, personas nuevas).
  pop: (el, from = {}) => run(el, { opacity: [0, 1], y: [from.y ?? 10, 0], scale: [from.scale ?? 0.92, 1] }, { bounce: 0.45 }),
  // Llama la atención una vez (un punto que cambia de color).
  ping: el => run(el, { scale: [1.9, 1] }, { bounce: 0.55, duration: 0.6 }),
  // Una pantalla que entra: sube un poco y se asienta.
  enter: el => run(el, { opacity: [0, 1], y: [14, 0] }, { bounce: 0.2, duration: 0.55 }),
  // Avisa cuando cambia la clase de un elemento.
  onClass(el, cb) {
    if (!el) return;
    let prev = el.className;
    new MutationObserver(() => { const now = el.className; if (now !== prev) { cb(now, prev); prev = now; } })
      .observe(el, { attributes: true, attributeFilter: ['class'] });
  },
};
