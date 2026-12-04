import type { Register } from 'claude-code'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'mastermind',
      description: 'Narsil Mastermind: voice, sessions and projects from one window',
    })
    return next(e)
  })

  on('command.run', { command: 'mastermind' }, async () => {
    return { text: 'Narsil Mastermind is loaded. The hub and the window are not built yet.' }
  })
}
