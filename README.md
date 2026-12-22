# Ver juntos

Una página para ver un directo de YouTube (o Twitch) con amigos, **cada uno en su dispositivo**, con su volumen, su calidad y sus subtítulos, pero todos en el mismo segundo del directo. Así se puede comentar por Discord sin spoilers.

- Se crea una sala pegando el enlace del directo y se comparte con un enlace. Sin registro: solo un nombre.
- Se usa el reproductor oficial de YouTube o Twitch. No se descarga ni se copia el vídeo.
- **Modo anfitrión:** una persona marca el punto y los demás se ajustan solos. Puede pasar el control a otro.
- **Modo libre:** cada uno se ajusta a mano y puede pulsar «Ir con…» junto al nombre de otra persona.
- Cronómetro grande, botones de ±0,5 / ±1 / ±5 / ±30 s, «Ir a» un tiempo exacto y un ajuste fino personal.
- Tema claro y oscuro (sigue al sistema o se elige con el botón de arriba a la derecha).
- Movimiento suave con [Motion](https://motion.dev): avisos con rebote, aviso cuando alguien entra, punto de estado que late cuando vas sincronizado. Si Motion no carga o el sistema pide «reducir movimiento», la página funciona igual, sin animaciones.

Todo es gratis: la página se publica en **GitHub Pages** y las salas se guardan en **Firebase** (plan gratuito).

---

## Cómo publicarla (paso a paso, sin experiencia previa)

Necesitas una cuenta de Google (para Firebase) y una de GitHub. Se tarda unos 15 minutos.

### Paso 1. Crear el proyecto de Firebase

1. Entra en <https://console.firebase.google.com> con tu cuenta de Google.
2. Pulsa **Crear un proyecto** (o «Añadir proyecto»).
3. Ponle un nombre, por ejemplo `ver-juntos`, y pulsa **Continuar**.
4. Cuando pregunte por Google Analytics, **desactívalo** (no hace falta) y pulsa **Crear proyecto**.
5. Espera a que termine y pulsa **Continuar**.

### Paso 2. Crear la base de datos

1. En el menú de la izquierda busca **Realtime Database**. Puede estar dentro de un grupo llamado «Compilación», «Build» o «Bases de datos».
   *Ojo: no es «Firestore Database», es **Realtime Database**.*
2. Pulsa **Crear base de datos**.
3. Ubicación: elige **Bélgica (europe-west1)** (es la más cercana a España). Pulsa **Siguiente**.
4. Elige **Empezar en modo bloqueado** y pulsa **Habilitar**.
5. Arriba verás una dirección parecida a `https://ver-juntos-xxxxx-default-rtdb.europe-west1.firebasedatabase.app`. Es la de tu base de datos; la usarás en el paso 4.

### Paso 3. Poner las reglas de seguridad

Las reglas deciden qué se puede hacer en la base de datos: impiden que alguien liste las salas, las borre o guarde basura.

1. Dentro de Realtime Database, abre la pestaña **Reglas**.
2. Borra todo lo que haya.
3. Abre el archivo [`database.rules.json`](database.rules.json) de esta carpeta, copia **todo** su contenido y pégalo.
4. Pulsa **Publicar**.

### Paso 4. Conectar la página con Firebase

1. Pulsa la **rueda dentada** que hay junto a «Descripción general del proyecto» (arriba a la izquierda) y luego **Configuración del proyecto**.
2. Baja hasta **Tus apps** y pulsa el icono **`</>`** (Web).
3. Ponle un apodo (por ejemplo `web`). **No** marques «Firebase Hosting». Pulsa **Registrar app**.
4. Aparecerá un bloque de código con algo así:
   ```js
   const firebaseConfig = {
     apiKey: "AIza...",
     authDomain: "ver-juntos-xxxxx.firebaseapp.com",
     databaseURL: "https://ver-juntos-xxxxx-default-rtdb.europe-west1.firebasedatabase.app",
     projectId: "ver-juntos-xxxxx",
     ...
   };
   ```
5. Abre el archivo [`js/firebase-config.js`](js/firebase-config.js) con cualquier editor de texto (TextEdit, el Bloc de notas…) y cambia cada valor de ejemplo por el tuyo. Copia solo lo que va entre comillas.
6. **Comprueba que `databaseURL` está.** Si en tu bloque no aparece, cópiala de la parte de arriba de la página de Realtime Database (paso 2.5).
7. Guarda el archivo.

> Estos datos no son secretos: cualquier página web que usa Firebase los lleva a la vista. Lo que protege la base de datos son las reglas del paso 3.

### Paso 5. Publicar en GitHub Pages

1. Entra en <https://github.com> e inicia sesión.
2. Arriba a la derecha pulsa **+** y luego **New repository**.
3. Nombre: `ver-juntos`. Déjalo en **Public** (GitHub Pages gratis solo funciona con repositorios públicos). Pulsa **Create repository**.
4. En la página del repositorio vacío pulsa el enlace **uploading an existing file**.
5. Abre esta carpeta en el Finder (o el Explorador de Windows), selecciona **todo menos la carpeta `node_modules`** y arrástralo a la ventana del navegador.
   Lo imprescindible es `index.html`, `manifest.webmanifest` y las carpetas `css`, `js` e `img`. Lo demás (`prototipo`, `herramientas`…) son pruebas y no molesta.
6. Espera a que se suban los archivos y pulsa **Commit changes**.
7. Ve a **Settings** (arriba) y luego a **Pages** (menú de la izquierda).
8. En «Build and deployment», en **Source** elige **Deploy from a branch**. En **Branch** elige **main** y la carpeta **/ (root)**. Pulsa **Save**.
9. Espera uno o dos minutos y recarga esa página. Arriba aparecerá la dirección de tu web, algo como `https://tu-usuario.github.io/ver-juntos/`.

### Paso 6. Probarla

1. Abre esa dirección, pega el enlace de un directo de YouTube, escribe tu nombre y pulsa **Crear sala**.
2. Pulsa **Copiar enlace** (arriba a la derecha) y ábrelo en otro dispositivo o pásalo por Discord. En el móvil el botón es **Invitar** y abre el menú de compartir.

Si al abrir la página sale «Falta configurar la base de datos», revisa el paso 4: el archivo `js/firebase-config.js` todavía tiene los valores de ejemplo.

**Para cambiar algo más adelante:** en GitHub, abre el archivo, pulsa el lápiz (**Edit**), cambia lo que quieras y pulsa **Commit changes**. La web se actualiza sola en un par de minutos.

---

## Instrucciones para tus amigos

(Puedes pegar esto en Discord.)

> 1. Abre el enlace de la sala y escribe tu nombre.
> 2. El vídeo empieza sin sonido: pulsa **Activar sonido** (o el altavoz del vídeo).
> 3. Si dice **Sincronizado** en verde, estás en el mismo segundo que los demás.
> 4. Al entrar, YouTube puede poner anuncios. Si sale **Saltar**, púlsalo. Al acabar, el vídeo se pone solo en el punto de los demás.
> 5. Volumen, calidad y subtítulos los cambias en el propio vídeo: solo te afectan a ti.
> 6. Si notas que vas un pelín antes o después que el resto, toca **Ajuste fino** (+ o −).
> 7. En el móvil, si bloqueas la pantalla o cambias de app, al volver se pone en su sitio solo. Si te pide «Toca para seguir viendo sincronizado», tócalo.

---

## Cómo funciona la sincronización (y sus límites)

Antes de construir la página se comprobó con un directo real (resultados en [`prototipo/RESULTADOS.md`](prototipo/RESULTADOS.md)):

- **YouTube:** en un directo, el reproductor oficial da la posición de cada persona en una línea de tiempo común a todos los navegadores. La página compara esa posición con la de la sala usando la hora del servidor de Firebase como reloj común. Si la diferencia es grande, salta. Si es pequeña, acelera o frena el vídeo un 10–25 % unos segundos, sin cortes.
- **Precisión medida** (Chrome y el navegador de la app de Claude, con el vídeo de un aeropuerto en directo):

  | Situación | Diferencia |
  |---|---|
  | Modo anfitrión, en reposo | entre 0,002 y 0,09 s |
  | Tras un salto del anfitrión | lo sigue en menos de 1 s y queda por debajo de 0,1 s en unos segundos |
  | Pausa y reanudación del anfitrión | se ajusta en unos 3 s (0,01 s) |
  | Modo libre, «Ir con…» | de 5 s a 0,02 s en un segundo |
  | Vista de móvil siguiendo al anfitrión | 0,006 s |

Límites que conviene saber:

- **Vídeos grabados** (YouTube y Twitch, `twitch.tv/videos/…`): se sincronizan con los mismos modos y botones. Twitch no deja cambiar la velocidad, así que ahí se corrige solo con saltos y el desfase puede llegar a 1 s. En móvil hay que pulsar reproducir en el vídeo para que arranque.
- **Los directos de Twitch no se pueden sincronizar al segundo.** Su reproductor oficial no deja elegir el punto de un directo, y al pausar y reanudar vuelve solo al directo. La página muestra cuánto retraso lleva cada uno respecto al streamer y un botón **Ir al directo**. Normalmente quedáis a 1–3 s unos de otros. El día de las pruebas Twitch no respondía desde la red de este equipo, así que la sala de Twitch solo se ha probado hasta donde se pudo (la interfaz y el mensaje de error).
- **No se puede ir por delante del directo.** Si alguien entra más tarde, su vídeo suele empezar más cerca del directo que el de los demás, y la página lo retrasa. Al revés (adelantarse más allá de lo emitido) es imposible, y la página lo avisa.
- **Directos sin «rebobinar».** Algunos canales desactivan volver atrás en sus directos. Ahí los saltos hacia atrás no funcionan.
- **Algunos vídeos no se pueden insertar** en otras páginas porque su dueño lo prohíbe. La página lo avisa.
- **Anuncios:** YouTube puede poner anuncios a cada uno al entrar (en las pruebas salieron hasta 3 seguidos). Mientras tanto la página muestra «Anuncio» y no cuenta ese tiempo. Al acabar se sincroniza sola.
- **Si el anfitrión bloquea el móvil o cambia de pestaña,** la sala sigue sin él, y al volver su vídeo se pone en el punto por el que va la sala. Para parar a todos, el anfitrión tiene que pulsar pausa en el vídeo.
- **Móviles:** el navegador obliga a empezar sin sonido y para el vídeo al bloquear la pantalla. Al volver, la página lo reanuda y lo pone en su sitio. Si el navegador no lo permite (pasa en iPhone), muestra un botón para tocar.
- **En móvil se salta menos** que en ordenador, porque cada salto tarda en cargar y se nota. Si algo va mal en un dispositivo, añade `&debug` al final de la dirección de la sala: aparece un botón **Copiar diagnóstico** bajo el vídeo.
- La precisión depende de que el reproductor informe bien de su posición. Si en algún dispositivo concreto se nota un desfase fijo, para eso está el **ajuste fino**.

### ¿Por qué Firebase y no Supabase?

Las dos tienen plan gratuito. Para esto, Firebase Realtime Database encaja mejor:

1. **Da la hora del servidor a cada dispositivo.** Es el reloj común para comparar posiciones aunque los relojes de cada móvil u ordenador vayan distintos.
2. **Sabe quién se desconecta** (cierra la pestaña, se queda sin red) y lo quita de la sala solo.
3. **No pausa los proyectos gratuitos por falta de uso.** Supabase sí lo hace tras una semana sin actividad, y aquí se usará de vez en cuando.

### Consumo del plan gratuito

Con 5 personas, cada una envía su posición una vez por segundo. Son unos 15 MB de descarga por hora de directo. El plan gratuito de Firebase (Spark) incluía, cuando se escribió esto, 10 GB de descarga al mes, 1 GB de almacenamiento y 100 conexiones a la vez. Compruébalo en <https://firebase.google.com/pricing>. Da para cientos de horas al mes.

Las salas viejas no se borran solas, pero ocupan muy poco. Si quieres limpiarlas: Firebase, Realtime Database, pestaña **Datos**, pasa el ratón sobre `rooms` y pulsa la papelera.

---

## Para desarrolladores: probar en local

No hace falta para publicar. Sirve para probar cambios sin tocar la base de datos real, con el emulador de Firebase.

Requisitos: Node.js y Java 21 (por ejemplo `brew install openjdk@21` en Mac).

```bash
npm install
```

```bash
JAVA_HOME=/opt/homebrew/opt/openjdk@21 PATH=/opt/homebrew/opt/openjdk@21/bin:$PATH npm run emulador
```

En otra terminal:

```bash
npm run servidor
```

Abre <http://localhost:8080>. En `localhost`, mientras `js/firebase-config.js` tenga los valores de ejemplo (o si añades `?emu` a la dirección), la página usa el emulador con las mismas reglas que la base de datos real.

Estructura:

| Archivo | Qué hace |
|---|---|
| `index.html`, `css/app.css` | Interfaz |
| `js/app.js` | Pantallas, sala, controles y pintado |
| `js/sync.js` | Lógica de sincronización (saltos con compensación aprendida y ajuste por velocidad) |
| `js/players.js` | Reproductores oficiales de YouTube y Twitch con una interfaz común |
| `js/room.js` | Conexión con Firebase (sala, miembros, hora del servidor) |
| `js/sources.js` | Lectura de enlaces de YouTube y Twitch |
| `js/reactions.js` | Reacciones con emojis: viajan en el campo `status`, así que no hay que cambiar las reglas de Firebase |
| `vendor/` | Motion (solo `animate`), guardado aquí para no depender de otra web |
| `tests/` | Pruebas de la sincronización y de los enlaces: `npm test` |
| `database.rules.json` | Reglas de seguridad de la base de datos |
| `prototipo/` | Pruebas de medición previas y sus resultados |

---

© 2026 · made by FINER
