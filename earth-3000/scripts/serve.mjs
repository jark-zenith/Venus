// Serves the built app on localhost. usage: node scripts/serve.mjs [port]
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
const root = join(import.meta.dirname, '../dist/client'), port = Number(process.argv[2] ?? 3000)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml' }
createServer(async (q, r) => {
  let path; try { path = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)) } catch { r.writeHead(400).end(); return }
  let file = join(root, path); if (file !== root && !file.startsWith(root + sep)) { r.writeHead(403).end(); return }
  let body; try { body = await readFile(file) } catch { if (extname(path)) { r.writeHead(404).end('Not found'); return } file = join(root, '_shell.html'); body = await readFile(file) }
  r.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'content-encoding': 'gzip', 'x-content-type-options': 'nosniff' }).end(gzipSync(body, { level: 4 }))
}).listen(port, '127.0.0.1', () => console.log(`Venus City: http://localhost:${port}`))
