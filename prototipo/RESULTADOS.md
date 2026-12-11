# Resultados del prototipo de sincronización (11/12/2026)

Directo de prueba en YouTube: `n4I0d44oBEs` (LAX 24/7, con DVR). Twitch: canal `kaicenat`.
Todos los clientes estaban en el mismo Mac, así que comparten reloj; las diferencias se miden interpolando las muestras en los mismos instantes.

## YouTube: funciona

| Prueba | Resultado |
|---|---|
| ¿`getCurrentTime()` es comparable entre clientes? | Sí. Es la posición dentro de la emisión (≈11,6 millones de s = segundos desde que empezó) y es la misma línea de tiempo en Chromium (2 reproductores), Chrome headless y Safari/WebKit. `t − getMediaReferenceTime()` coincide en los cuatro con un margen de ±0,3 s (ruido de muestreo). |
| Desfase natural al entrar | 4,5–5,3 s entre clientes que entran en momentos distintos: el problema que hay que resolver. |
| Precisión de `seekTo()` (8 saltos de ±0,5, ±1, ±5, ±30 s) | Siempre se queda corto entre 0,08 y 0,22 s (media −0,14 s), por el tiempo de carga tras el salto. Es un sesgo constante, así que se compensa. |
| `setPlaybackRate()` en directo | Se permite de 0,25× a 2×. Con 1,1× durante 10 s ganó 0,99 s (1,0 esperado) y con 1,25× durante 8 s, 2,03 s (2,0 esperado), sin cortes. |
| Bucle automático (salto compensado + velocidad) | De −17,26 s a **+0,067 s** en un solo salto, estable 45 s. |

Inconvenientes observados:
- Con la pestaña o la ventana en segundo plano, el navegador pausa los vídeos silenciados. Es lo mismo que pasará en el móvil al bloquear la pantalla.
- YouTube rechaza Chrome headless (`ump.spsrejectfailure`, su protección contra bots), así que no vale para hacer pruebas automáticas largas.

## Twitch: no se puede sincronizar

- `getCurrentTime()` cuenta desde que carga cada reproductor (no es comparable).
- `getPlaybackStats().hlsLatencyBroadcaster` sí da la latencia de cada uno respecto al streamer (p. ej. 6,1 s frente a 5,0 s), pero no he podido comprobar que coincida con lo que se ve.
- Pausar 3 s para retrasarse **no funciona**: al reanudar, el reproductor se recarga (t vuelve a 0) y salta al borde del directo con menos latencia (0,9–1,6 s). Acabó *por delante* del otro. Solo lo probé una vez, porque después Twitch dejó de responder desde este equipo.
