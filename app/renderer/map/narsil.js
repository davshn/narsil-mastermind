// Narsil at the map's core, from narsil-check's hooks/map/narsil.ts, grown through narsil-pet's five stages. Her
// pictures are files beside the page rather than data URIs, so the drawing stays small; the paths resolve against
// renderer/index.html. Stage 1 (the hatchling) sits in narsil/, each later one in narsil/etapa<n>/.
const art = (stage, name, width, height) => ({ src: stage === 1 ? `narsil/${name}` : `narsil/etapa${stage}/${name}`, width, height })

// Each picture's width at its height (128 animated, 150 still), light then dark, by stage.
const SIZES = {
  1: { parada: [[88, 98], [90, 106]], trabajando: [[84, 92], [91, 100]] },
  2: { parada: [[88, 84], [90, 106]], trabajando: [[82, 90], [90, 99]] },
  3: { parada: [[86, 80], [89, 105]], trabajando: [[82, 94], [89, 99]] },
  4: { parada: [[88, 98], [89, 105]], trabajando: [[80, 94], [89, 100]] },
  5: { parada: [[78, 98], [88, 105]], trabajando: [[82, 92], [88, 99]] },
}
export const STAGES = Object.keys(SIZES).length

/** Her animated loop of a pose first, her still picture after it. */
function pose(stage, name) {
  const [[animatedLight, animatedDark], [stillLight, stillDark]] = SIZES[stage][name]
  return [
    { light: art(stage, `animada-${name}-claro.webp`, animatedLight, 128), dark: art(stage, `animada-${name}-oscuro.webp`, animatedDark, 128) },
    { light: art(stage, `${name}-claro.png`, stillLight, 150), dark: art(stage, `${name}-oscuro.png`, stillDark, 150) },
  ]
}

/** Whether anything on the board is running: Narsil is awake for it. */
export const isWorking = board => board.entries.some(e => e.status === 'run')

/** Asleep while nothing runs, awake while work does, at her stage of growth (1 to 5). */
export const narsilFor = (board, stage = 1) => {
  const grown = Math.min(STAGES, Math.max(1, Math.floor(Number(stage) || 1)))
  return pose(grown, isWorking(board) ? 'trabajando' : 'parada')
}
