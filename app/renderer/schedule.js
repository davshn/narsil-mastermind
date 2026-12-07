// Scheduling a cloud task by voice: «programa una tarea en backend para revisar las dependencias cada lunes a las 9»
// names a repository of the projects folder and what to run when. The window cannot reach the cloud tasks itself, so
// it asks a conversation of Claude to create one with RemoteTrigger. No DOM: app.js applies it.
import { plain } from './approve.js'
import { LEADING, repoNamed } from './open.js'

// «programa una tarea …», or «crea una tarea programada / en la nube …»: «crea una tarea en anduril» alone is
// a to-do of Anduril, and stays a message.
const SCHEDULE = [
  /^(?:programa|programame|programar) una tarea (?:programada )?(?:en la nube )?en (.+)$/,
  /^(?:crea|creame|crear) una tarea (?:programada (?:en la nube )?|en la nube )en (.+)$/,
]

/**
 * What a dictation asks: { repo, task? } to schedule a cloud task in a repository, { unknown } when its name fits
 * none or several, undefined when it is a message.
 */
export function scheduleFrom(text, repos) {
  const said = plain(String(text ?? '')).replace(/^nar ?[sc]{1,2}i[sl]{0,2} /, '')
  const asked = SCHEDULE.map(pattern => pattern.exec(said)).find(Boolean)
  if (!asked) return undefined
  const words = asked[1].split(' para ')[0].split(' ')
  while (words.length > 1 && LEADING.has(words[0])) words.shift()
  const name = words.join(' ')
  const repo = repoNamed(name, repos)
  if (!repo) return { unknown: name }
  const task = /\sen\s.+?\spara\s+(.+)$/i.exec(String(text))?.[1]?.trim()
  return task ? { repo, task } : { repo }
}

/** What the conversation that schedules it is told: one cloud task in that repository, asked about when unclear. */
export function scheduleOrder(repo, task) {
  return [
    `Programa una tarea en la nube para el repositorio \`${repo.path}\`, pedida por voz desde la ventana de Narsil Mastermind: «${task}».`,
    `1. Lee su remoto con \`git -C "${repo.path}" remote get-url origin\`; si no está en GitHub, dilo en una línea y no hagas nada más.`,
    '2. Mira con `RemoteTrigger` action "list" si ya hay una tarea con ese propósito en ese repositorio; si la hay, dilo y no crees otra.',
    '3. Si no queda claro qué debe hacer la tarea o cuándo, haz al dueño una sola pregunta en vez de suponerlo, y no la crees hasta que responda.',
    '4. Créala con `RemoteTrigger` action "create" sobre ese repositorio (sigue la skill `schedule` si la tienes): un nombre corto en español, un prompt completo que se entienda sin esta conversación, y el horario pedido, cron para lo que se repite o una sola ejecución para lo que ocurre una vez. Comprueba que la hora que devuelve el servidor es la pedida en hora local.',
    'No hagas nada más y responde en una línea con su nombre, la próxima ejecución en hora local y su enlace.',
  ].join('\n')
}
