# narsil-mastermind

_Updated 2026-12-04 01:49 UTC_

## Brief
**Problem:** El trabajo está repartido en tres piezas: narsil-boss orquesta desde una conversación de texto, narsil-idea facilita proyectos desde otro mod, y la voz depende de que la app de Claude esté al frente. No puedo dirigir varias conversaciones ni aprobar permisos sin tocar el mouse.

**Goal:** Una sola app de escritorio de asistente de voz que reemplaza a narsil-boss y a narsil-idea: orquesta con las reglas de narsil-boss (sesiones por proyecto, acuerdo de trabajo, reportes, freno de gasto, pausar y retomar, decisiones, Anduril), facilita proyectos con las acciones de narsil-idea (brief, ideas, plan, próximos pasos, imagen conceptual, panel), escucha siempre, aprueba por voz los permisos y responde las preguntas de Claude. Todo el trabajo sigue ocurriendo en Claude Code con mi suscripción.

**Audience:** Solo yo, en mi PC con Windows.

**Constraints:**
- Mod de Claude Code con una ventana Electron.
- Claude Code usa la suscripción, sin API key de Anthropic; la voz usa una clave de la Gemini API.
- Las reglas de narsil-boss se mantienen tal cual, incluidas las ya decididas: abrir sesiones sin pedir permiso, aprobar siempre la revisión de gentle-ai, nunca push, PR ni merge sin mí.
- Aprobar por voz exige una palabra de confirmación distinta y leer en voz alta qué se aprueba.
- Ignora el audio de fondo.
- La transcripción funciona sin que Claude tenga el foco.

## Ideas
- ✓ Ventana del concepto: al centro el mapa mental de narsil-check con toda su funcionalidad; alrededor Brief, Files, Ideas, Plan, Next steps y Warnings; un cuadro de imagen conceptual o diagrama de flujo según el tipo de proyecto; y el chat con su cuadro de texto como en la app. `dzdprx`
- ✓ Hub local: un solo proceso por PC (como el servidor de narsil-pet) al que cada conversación reporta por el mod; la ventana Electron lo lee. `sa8v2t`
- ✓ Mod en cada sesión: tool.check aprueba o niega permisos según la voz, tool.call responde las preguntas de Claude (AskUserQuestion) y prompt.submit envía lo dictado. `on9cb3`
- ✓ Conversación orquestadora: recibe las reglas de narsil-boss por prompt.compose y abre las sesiones de proyecto con su brief, como boss hoy. `02yg82`
- ✓ Warnings con contenido real: freno de gasto al 80 %, sesiones bloqueadas esperando una decisión, CI fallido y rama atrasada. `fpc5it`
- ✓ Voz de salida: lee en voz alta qué se va a aprobar y el resumen de cada reporte, con la decisión primero. `xj4q2d`
- ✗ ~~Transcripción a comparar: reconocedor local de Windows (el que usa narsil-pet), Gemini Live, o Web Speech dentro de Electron.~~ `qehv50`
- ✗ ~~Transcripción híbrida: reconocedor local de Windows con gramática cerrada para la palabra de activación y la de confirmación (aprobar permisos nunca sale del PC), y Gemini Live por API (clave de Google, nivel pago ~USD 0,005/min para no ceder el audio) solo para el dictado largo.~~ `g6mflz`
- ✓ Transcripción híbrida: reconocedor local de Windows con gramática cerrada para la palabra de activación y la de confirmación (aprobar nunca depende de la nube), y Gemini Live por API solo para el dictado largo. `tu6eww`
- ✓ Voz de salida solo con Google (Gemini), para que todo suene parejo: lectura de aprobaciones, avisos, reportes y respuestas del chat. `rby058`
- ✗ ~~Gemini API empieza en el nivel gratuito, con un ajuste para pasar al nivel pago (Google deja de usar el audio y el texto para mejorar sus productos).~~ `myckzh`
- ✓ Gemini API empieza en el nivel gratuito; pasar al pago se hace en Google activando la facturación. La app no sabe ni muestra en qué nivel está. `6jh2ji`

## Plan
1. Repo y esqueleto: repo narsil-mastermind con tres partes: el mod, el hub y la app Electron.
2. Hub local: un proceso por PC en 127.0.0.1, siguiendo el patrón del servidor de narsil-pet; registro de sesiones, eventos, permisos pendientes y preguntas.
3. Mod en cada sesión: reporta al hub el estado, las llamadas a herramientas para el mapa, los permisos y las preguntas; recibe del hub las decisiones de tool.check, las respuestas a AskUserQuestion y los prompts dictados.
4. Ventana Electron con el diseño del concepto: mapa mental portado de narsil-check al centro; paneles Brief, Files, Ideas, Plan, Next steps, Warnings y Concepto/diagrama alrededor; chat abajo.
5. Portar narsil-idea: sus herramientas y el registro docs/project/ pasan al mod, y la ventana reemplaza el panel del navegador.
6. Orquestadora con las reglas de boss: recibe las reglas por prompt.compose con las plantillas de brief y reporte, abre las sesiones de proyecto y alimenta Warnings (freno de gasto, sesiones bloqueadas, CI, rama atrasada).
7. Voz de entrada: reconocedor local de Windows con gramática cerrada para la palabra de activación y la de confirmación, y Gemini Live para el dictado.
8. Voz de salida: todo con la voz de Gemini.
9. Aprobación por voz completa: la app lee en voz alta qué se aprueba, espera la palabra de confirmación e ignora el audio de fondo; se prueba con fragmentos sueltos.
10. Retirar narsil-boss y narsil-idea: migrar las decisiones y las plantillas, y después desinstalar los dos mods.

## Next steps
- Repo y esqueleto: crear el repo narsil-mastermind con tres partes: el mod, el hub y la app Electron.
- Hub local: un proceso por PC en 127.0.0.1, con el patrón del servidor de narsil-pet; registro de sesiones, eventos, permisos pendientes y preguntas.
- Mod en cada sesión: reporta al hub y recibe de él las decisiones de tool.check, las respuestas a AskUserQuestion y los prompts dictados.

## Files
- `references/style-reference.webp` — Referencia de estilo del panel: vidrio oscuro con bordes de neón; Mastermind lo lleva a la paleta de Narsil.

## Concept image
![Concept](concept.jpg)

Prompt: A futuristic desktop app dashboard UI, front view, 16:9 landscape. Dark glassmorphism panels with octagonal cut corners and glowing neon edges, night-sea palette: deep teal-black background, cyan (#59ede3) and amber (#efbc65) glows with touches of violet and soft green. In the middle sits a large animated mind map: at its heart, inside a glowing circle with a thin amber ring, a cute chibi sea serpent curled in a spiral, big friendly eyes, small soft fins, no horns, no legs, no wings, teal and cyan scales with a pale belly; ten small glowing nodes around her linked by luminous spokes with traveling pulses, a faint route joining a few nodes, tiny dots orbiting one node. Separate panels around the mind map, each joined by a glowing curved line: Project brief across the top center; Files and below it Ideas on the left; Project plan and below it Next steps on the right; one small amber Warnings panel near the right edge; a large Concept panel with a flow diagram in the lower left; a wide Chat panel along the bottom center with blurred placeholder text bars, a message input box and a glowing microphone button. The only readable words are the panel titles. Polished, high detail, crisp UI, no logos, no people.
