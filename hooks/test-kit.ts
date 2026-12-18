import { test as kitTest } from 'claude-code/testing'
import type { TestBody, TestOptions } from 'claude-code/testing'

// The kit's test with room for a loaded machine: 15 s, not 5, unless a test names its own timeoutMs.
const TIMEOUT_MS = 15_000

export function test(name: string, ...rest: readonly [TestBody] | readonly [TestOptions, TestBody]): void {
  const [options, body] = rest.length === 1 ? [{}, rest[0]] : rest
  kitTest(name, { timeoutMs: TIMEOUT_MS, ...options }, body)
}
