// Baby Narsil at the map's core, from narsil-check's hooks/map/narsil.ts. Her
// pictures are files beside the page rather than data URIs, so the drawing
// stays small; the paths resolve against renderer/index.html.
const art = (name, width, height) => ({ src: `narsil/${name}`, width, height })

const ASLEEP = [
  { light: art('animada-parada-claro.webp', 88, 128), dark: art('animada-parada-oscuro.webp', 98, 128) },
  { light: art('parada-claro.png', 90, 150), dark: art('parada-oscuro.png', 106, 150) },
]
const AWAKE = [
  { light: art('animada-trabajando-claro.webp', 84, 128), dark: art('animada-trabajando-oscuro.webp', 92, 128) },
  { light: art('trabajando-claro.png', 91, 150), dark: art('trabajando-oscuro.png', 100, 150) },
]

/** Whether anything on the board is running: baby Narsil is awake for it. */
export const isWorking = board => board.entries.some(e => e.status === 'run')

/** Asleep while nothing runs, awake while work does; her animated loop first, her still picture after it. */
export const narsilFor = board => (isWorking(board) ? AWAKE : ASLEEP)
