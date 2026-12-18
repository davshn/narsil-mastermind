import { expect } from 'claude-code/testing'
import { test } from '../test-kit'

import { parseCi, parsePrs, parseRemoteHead, readBranch, readCi, readPrs } from './repo'

// What Warnings reads of a repository: gh's checks and the branch against the remote's default branch.

const SHA = 'a'.repeat(40)

test('parseCi names the failing checks and counts the pending ones of an open pull request', () => {
  const view = {
    number: 12,
    state: 'OPEN',
    statusCheckRollup: [
      { __typename: 'CheckRun', name: 'build', status: 'COMPLETED', conclusion: 'FAILURE' },
      { __typename: 'CheckRun', name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS' },
      { __typename: 'CheckRun', name: 'test', status: 'IN_PROGRESS', conclusion: '' },
      { __typename: 'CheckRun', name: 'e2e', status: 'COMPLETED', conclusion: 'TIMED_OUT' },
      { __typename: 'StatusContext', context: 'ci/legacy', state: 'ERROR' },
      { __typename: 'StatusContext', context: 'deploy', state: 'PENDING' },
      { __typename: 'CheckRun', name: 'build', status: 'COMPLETED', conclusion: 'FAILURE' },
    ],
  }
  expect(parseCi(JSON.stringify(view))).toEqual({ pr: 12, failing: ['build', 'e2e', 'ci/legacy'], pending: 2 })
})

test('parseCi reads nothing of a closed pull request or of output that is not a view', () => {
  expect(parseCi(JSON.stringify({ number: 3, state: 'MERGED', statusCheckRollup: [] }))).toBe(undefined)
  expect(parseCi('no pull requests found')).toBe(undefined)
  expect(parseCi('null')).toBe(undefined)
  expect(parseCi(JSON.stringify({ number: 'x', state: 'OPEN' }))).toBe(undefined)
  expect(parseCi(JSON.stringify({ number: 4, state: 'OPEN' }))).toEqual({ pr: 4, failing: [], pending: 0 })
})

test('parseRemoteHead reads the default branch and its commit from ls-remote --symref', () => {
  expect(parseRemoteHead(`ref: refs/heads/main\tHEAD\n${SHA}\tHEAD\n`)).toEqual({ base: 'main', sha: SHA })
  expect(parseRemoteHead(`${SHA}\tHEAD\n`)).toBe(undefined)
  expect(parseRemoteHead('')).toBe(undefined)
})

type Answers = Record<string, { exitCode: number; stdout: string }>
const runner = (answers: Answers) => {
  const ran: string[] = []
  return {
    ran,
    run: async (argv: readonly string[]) => {
      const line = argv.join(' ')
      ran.push(line)
      return answers[line] ?? { exitCode: 1, stdout: '' }
    },
  }
}

test('readBranch counts the commits of the default branch the branch lacks', async () => {
  const { run, ran } = runner({
    'git rev-parse --abbrev-ref HEAD': { exitCode: 0, stdout: 'feat/x\n' },
    'git ls-remote --symref origin HEAD': { exitCode: 0, stdout: `ref: refs/heads/main\tHEAD\n${SHA}\tHEAD\n` },
    [`git rev-list --count HEAD..${SHA}`]: { exitCode: 0, stdout: '3\n' },
  })
  expect(await readBranch(run)).toEqual({ name: 'feat/x', base: 'main', behind: 3 })
  // Read-only: nothing fetches, merges or switches.
  expect(ran.some(line => /fetch|merge|pull|switch|checkout/.test(line))).toBe(false)
})

test('a default branch commit never fetched here is behind by an unknown count', async () => {
  const { run } = runner({
    'git rev-parse --abbrev-ref HEAD': { exitCode: 0, stdout: 'HEAD\n' },
    'git ls-remote --symref origin HEAD': { exitCode: 0, stdout: `ref: refs/heads/main\tHEAD\n${SHA}\tHEAD\n` },
  })
  expect(await readBranch(run)).toEqual({ name: 'detached', base: 'main', behind: null })
})

test('parsePrs keeps the open pull requests with a web address, drafts marked', () => {
  const list = [
    { number: 59, title: 'feat: one', url: 'https://github.com/o/r/pull/59', isDraft: false },
    { number: 60, title: 'wip', url: 'https://github.com/o/r/pull/60', isDraft: true },
    { number: 61, title: 'no address', url: 'file:///C:/x' },
    { number: 'x', title: 'bad', url: 'https://github.com/o/r/pull/1' },
  ]
  expect(parsePrs(JSON.stringify(list))).toEqual([
    { number: 59, title: 'feat: one', url: 'https://github.com/o/r/pull/59', isDraft: false },
    { number: 60, title: 'wip', url: 'https://github.com/o/r/pull/60', isDraft: true },
  ])
  expect(parsePrs('[]')).toEqual([])
  expect(parsePrs('not json')).toBe(undefined)
  expect(parsePrs('{}')).toBe(undefined)
})

test('readPrs lists the open pull requests read-only, and nothing when gh fails', async () => {
  const line = 'gh pr list --state open --json number,title,url,isDraft --limit 10'
  const pr = { number: 7, title: 'fix', url: 'https://github.com/o/r/pull/7', isDraft: false }
  const { run, ran } = runner({ [line]: { exitCode: 0, stdout: JSON.stringify([pr]) } })
  expect(await readPrs(run)).toEqual([pr])
  expect(ran).toEqual([line])
  expect(await readPrs(runner({}).run)).toBe(undefined)
})

test('without a remote, or outside a repository, there is no branch to read', async () => {
  expect(await readBranch(runner({ 'git rev-parse --abbrev-ref HEAD': { exitCode: 0, stdout: 'main' } }).run)).toBe(undefined)
  expect(await readBranch(runner({}).run)).toBe(undefined)
})

test('readCi asks gh for the branch pull request and reads nothing when gh fails', async () => {
  const view = JSON.stringify({ number: 7, state: 'OPEN', statusCheckRollup: [] })
  const { run, ran } = runner({ 'gh pr view --json number,state,statusCheckRollup': { exitCode: 0, stdout: view } })
  expect(await readCi(run)).toEqual({ pr: 7, failing: [], pending: 0 })
  expect(ran).toEqual(['gh pr view --json number,state,statusCheckRollup'])
  expect(await readCi(runner({}).run)).toBe(undefined)
})
