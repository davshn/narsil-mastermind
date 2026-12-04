// Narsil Mastermind's hub: one local server per computer that every session's
// mod reports to and the window reads from. This first version only answers
// whether it is up.
import { createServer } from 'node:http'

const requestedPort = Number(process.env.MASTERMIND_PORT ?? 47290)

const server = createServer((req, res) => {
  // Only this address: a site that points its own name at 127.0.0.1 (DNS
  // rebinding) reaches the server under that name, and is turned away.
  const { port } = server.address()
  if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) {
    res.writeHead(403).end()
    return
  }
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ name: 'narsil-mastermind-hub', ok: true }))
    return
  }
  res.writeHead(404).end()
})

server.listen(requestedPort, '127.0.0.1', () => {
  console.log(`listening ${server.address().port}`)
})
