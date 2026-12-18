import { hmacSha256 } from './hmac'

type Fetch = { url: string; init?: { method?: string; headers?: Record<string, string>; body?: unknown } }
type Reply = { value: { status: number; ok: boolean; headers: Record<string, string>; text: string } }

// The token a request was signed with, as the hub checks it: undefined for one that is not signed with it.
export function signer(token: string, e: Fetch): string | undefined {
  const { 'x-mastermind-nonce': nonce, 'x-mastermind-sign': sign } = e.init?.headers ?? {}
  const path = e.url.replace(/^http:\/\/[^/]+/, '')
  const body = typeof e.init?.body === 'string' ? e.init.body : ''
  return nonce && sign === hmacSha256(token, `request\n${nonce}\n${e.init?.method ?? 'GET'}\n${path}\n${body}`) ? token : undefined
}

// A test's hub answers as the real one: a request signed with the token gets the proof on its answer, now or once
// the handler's promise settles.
export function asHub<On extends (...args: never[]) => unknown>(on: On, token: () => string): On {
  const wrapped = (name: string, handler: (ctx: unknown, e: Fetch) => Reply | Promise<Reply>) =>
    (on as unknown as (name: string, handler: unknown) => unknown)(name, (ctx: unknown, e: Fetch) => {
      const answer = handler(ctx, e)
      return answer instanceof Promise ? answer.then(reply => withProof(reply, e)) : withProof(answer, e)
    })
  const withProof = (reply: Reply, e: Fetch): Reply => {
    const nonce = e.init?.headers?.['x-mastermind-nonce']
    if (!nonce || signer(token(), e) === undefined) return reply
    const { status, text, headers } = reply.value
    return { value: { ...reply.value, headers: { ...headers, 'x-mastermind-proof': hmacSha256(token(), `response\n${nonce}\n${status}\n${text}`) } } }
  }
  return wrapped as unknown as On
}
