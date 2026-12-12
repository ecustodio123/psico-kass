import { createServer, request } from 'node:http'

createServer((incoming, response) => {
  const path = incoming.url ?? ''
  const hostname = path.startsWith('/functions/v1/merchant-hosted-demo/') ? 'checkout'
    : path.startsWith('/functions/v1/merchant-recovery/') ? 'recovery' : null
  if (!hostname) {
    response.writeHead(404, { 'cache-control': 'no-store' }).end()
    return
  }
  const forwarded = request({ hostname, port: 9000, path, method: incoming.method, headers: incoming.headers }, upstream => {
    response.writeHead(upstream.statusCode ?? 503, upstream.headers)
    upstream.pipe(response)
  })
  forwarded.setTimeout(7000, () => forwarded.destroy())
  forwarded.on('error', () => {
    if (!response.headersSent) response.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    response.end('{"error":"edge_unavailable"}')
  })
  incoming.pipe(forwarded)
}).listen(9000, '0.0.0.0')
