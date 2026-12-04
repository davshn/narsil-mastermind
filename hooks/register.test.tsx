import { expect, test } from 'claude-code/testing'

// The engine stamps origin and presentation on a typed command; a test leaves them out.
const mastermind = (args: string) => ({ command: 'mastermind', args }) as never

test('/mastermind says the mod is loaded and the hub is not built yet', async ($, on) => {
  const registered: string[] = []
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => {
    registered.push(e.name)
    return { value: { command: e.name } }
  })

  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  const ran = await $.command.run(mastermind(''))

  expect(registered).toEqual(['mastermind'])
  expect(ran.text).toBe('Narsil Mastermind is loaded. The hub and the window are not built yet.')
})
