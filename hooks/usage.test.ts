import { expect } from 'claude-code/testing'
import { test } from './test-kit'

import { CACHE_MINUTES_KEY, CACHE_MINUTES_PLAN, cacheField, cacheMinutesFor, contextField } from './usage'

test('the context field keeps a whole percent, the tokens and the window, and nothing without them', () => {
  expect(contextField({ percent: 41.6, tokens: 83_210.4, window: 200_000 })).toEqual({ percent: 42, tokens: 83_210, window: 200_000 })
  expect(contextField({ percent: 130, window: 200_000 })).toEqual({ percent: 100, window: 200_000 })
  expect(contextField({ window: 200_000 })).toBe(undefined)
  expect(contextField({ percent: 10, window: 0 })).toBe(undefined)
  expect(contextField(undefined)).toBe(undefined)
})

test('the cache lasts an hour on a plan and five minutes on a key, from the last request', () => {
  expect(cacheMinutesFor(true)).toBe(CACHE_MINUTES_PLAN)
  expect(cacheMinutesFor(false)).toBe(CACHE_MINUTES_KEY)
  expect(cacheField(1_000_000, 60)).toEqual({ endsAt: 1_000_000 + 3_600_000, minutes: 60 })
})
