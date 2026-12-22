# ver-juntos

Salas para ver un directo a la vez, cada uno en su dispositivo. Sin compilación. Interfaz, comentarios y respuestas en español. El montaje de Firebase está en `README.md`.

- Pruebas: `npm test`.
- Lo que llega a `main` se publica solo en GitHub Pages. No hay entorno de pruebas.
- Las reglas de `database.rules.json` no se publican con la página: hay que pegarlas a mano en la consola de Firebase. Si las cambias, dilo.
- Comparte origen (`localStorage` y caché) con las demás apps de `finercarlos.github.io`, que están en otros repositorios. Usa claves con el prefijo de la app y no borres cachés ajenas.
- Las librerías van dentro de `vendor/`, no se cargan de fuera (salvo Firebase y los reproductores).

## Cuánto comprobar

- Prueba una vez lo que hayas cambiado. En lo visual, mira capturas de móvil y escritorio, en claro y en oscuro si la página tiene los dos temas.
- Haz lo que se ha pedido. Si ves otra cosa que merezca la pena, apúntala al final y no la toques.
