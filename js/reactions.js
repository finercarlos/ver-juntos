// Reacciones con emoji. Viajan en el campo «status» de cada persona (texto de hasta 16 letras),
// que las reglas de Firebase ya permiten: así no hay que cambiarlas en la consola.
// Formato: «r:<emoji>:<contador>». El contador distingue dos reacciones iguales seguidas.
export const EMOJIS = ['🔥', '😂', '😱', '👏', '❤️', '⚽'];

export const packReaction = (i, n) => `r:${i}:${n}`;

// Devuelve el emoji, o null si el estado no es una reacción (o es de una versión que no conocemos).
export function unpackReaction(status) {
  const m = /^r:(\d):\d{1,2}$/.exec(status || '');
  return (m && EMOJIS[+m[1]]) || null;
}
