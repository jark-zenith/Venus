// Serves the built main site on localhost the way the host does, with the same security header. usage: node scripts/site.mjs <port> [folder]
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
const root = resolve(import.meta.dirname, process.argv[3] ?? '../../dist'), types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' }
const host = JSON.parse(await readFile(resolve(import.meta.dirname, '../../vercel.json'), 'utf8')).headers.flatMap((h) => h.headers).find((h) => h.key === 'Content-Security-Policy').value.replace(/;?\s*upgrade-insecure-requests/, '') // localhost has no https
createServer(async (q, r) => {
  let path; try { path = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)) } catch { r.writeHead(400).end(); return }
  const base = join(root, path); if (base !== root && !base.startsWith(root + sep)) { r.writeHead(403).end(); return }
  for (const f of [base, `${base.replace(/[\\/]$/, '')}.html`, join(base, 'index.html')]) if ((await stat(f).catch(() => null))?.isFile()) { r.writeHead(200, { 'content-type': types[extname(f)] ?? 'application/octet-stream', 'content-security-policy': host, 'referrer-policy': 'strict-origin-when-cross-origin' }).end(await readFile(f)); return }
  r.writeHead(404).end('Not found')
}).listen(Number(process.argv[2]), '127.0.0.1')
