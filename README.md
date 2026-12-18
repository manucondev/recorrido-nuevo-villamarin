# Nuevo Benito Villamarín en 3D

**Demo:** https://recorrido-nuevo-villamarin.vercel.app

![El nuevo Benito Villamarín de noche, visto desde el aire](public/og.jpg)

> **In English:** a browser 3D viewer of the redesigned Real Betis stadium. Pick any of its 60,000 seats and
> see the pitch from there, by day or by night, with a crowd, a real 12-second play (SkillCorner tracking data)
> and a path-traced "HD photo" mode. TypeScript, Three.js and Vite, with the stadium generated procedurally
> from its published measurements and the neighbourhood built from OpenStreetMap.

Un visor web del nuevo estadio del Betis, con las medidas del proyecto reformado presentado el 10 de diciembre
de 2026. La idea es sencilla: antes de comprar un abono, ver el campo desde tu asiento.

## Qué se puede hacer

- **Buscar tu asiento** por grada, anfiteatro, sector, fila y número, o pinchando en la grada. La vista se
  coloca a la altura de los ojos de una persona sentada. El asiento queda en la dirección, así que se puede
  compartir el enlace.
- **Cambiar de día a noche.** De día el cielo es una foto real y el sol está donde está en ella. De noche se
  encienden los focos, las pantallas y las farolas del barrio.
- **Llenar el estadio:** público vestido de verdiblanco, banderas en la grada de animación y el himno.
- **Ver una jugada** de 12 segundos con el movimiento real de los jugadores, sacado de los datos abiertos de
  SkillCorner, sobre el césped del nuevo estadio.
- **Hacer una foto HD** desde tu asiento: la misma vista calculada con trazado de rayos, en vertical
  1080 × 1920 para redes.
- **En el móvil** funciona en un modo ligero: menos resolución interna, sin oclusión ambiental y sombras más
  pequeñas.

## Cómo está hecho

El estadio no es un modelo 3D descargado: se genera en código a partir de sus medidas.

| Parte | Cómo |
|---|---|
| Medidas | `stadium.config.ts`: cada medida dice si es oficial o estimada y de dónde sale. Un test comprueba que las estimadas suman los 60.000 asientos oficiales. |
| Cuenco | Un perfil de sección (`geometry/section.ts`) barrido a lo largo del contorno del campo (`geometry/sweep.ts`, `geometry/loop.ts`). |
| Asientos | 60.000 asientos instanciados, con una pieza moldeada (`geometry/seatShell.ts`). El resaltado de zona y sector va en el sombreador, así que cambiar de zona no recorre los asientos. |
| Sombra bajo los vuelos | `geometry/occlusion.ts`: un mapa de luz analítico que calcula cuánto del anillo de focos ve cada fila según el anfiteatro que tiene encima. |
| Público | Lógica pura y determinista (`seats/crowd.ts`): misma semilla, mismo público al recargar. |
| Barrio | Calles y edificios de OpenStreetMap. Las manzanas que OSM deja vacías se rellenan con casas estimadas (`geometry/infill.ts`). |
| Luz | Mapa de entorno propio para el cuenco, postprocesado (SSAO, bloom, tone mapping) y farolas pintadas en un mapa de luz en vez de cientos de luces reales. |
| Foto HD | `three-gpu-pathtracer` con eliminación de ruido. |

**Tests:** 74 tests en 13 ficheros con Vitest, sobre la geometría, los asientos, el público, la búsqueda y las
cámaras.

## Ejecutarlo

```bash
npm ci
npm run dev        # servidor local de Vite
npm test           # tests
npm run build      # comprueba tipos y compila a dist/
```

Se despliega en Vercel (`vercel.json`).

## Créditos

- Texturas, cielo y modelos de vegetación y mobiliario: [Poly Haven](https://polyhaven.com), CC0
  (detalle en `public/tex/FUENTES.txt`).
- Tipografía Barlow Semi Condensed, de Jeremy Tribby: SIL Open Font License 1.1.
- Calles y edificios: © colaboradores de OpenStreetMap, ODbL.
- Movimiento de la jugada: SkillCorner Open Data, MIT.
- El escudo del Real Betis Balompié y las marcas de LaLiga, Hummel, GREE y Trainline pertenecen a sus
  dueños. Este es un proyecto personal, sin relación con el club.

Diseñado y hecho por Manuel Conde.
