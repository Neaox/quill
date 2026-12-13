import { createReadStream } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { extname, join } from 'node:path'

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'

/**
 * The built web app, served by the server itself (quill-plan.md §25: "One
 * container image containing server and built web app"). In development and
 * in the end-to-end runs Vite serves it and proxies the server's paths; in a
 * deployment `WEB_ROOT` names `apps/web/dist` and this answers instead, so
 * one process on one origin serves everything.
 *
 * - **The page is `index.html`, for any address of the app**: a GET or HEAD
 *   from a browser asking for HTML, at a path the server does not own. Each
 *   answer stamps this response's CSP nonce on its `<script>` tags, because
 *   the page carries one inline script (the theme applied before first paint)
 *   and the policy allows no `unsafe-inline` (ADR-011). It is never cached
 *   without asking, so a deploy reaches every reader at their next load.
 * - **Assets are the files the build wrote to `assets/`, by name, and nothing
 *   else**: the directory is listed once at start and a request is answered
 *   only for a name in that list, so no path a request spells can reach
 *   another file. Their names carry their content hash, so they are cached
 *   for a year as immutable.
 * - **The server's own paths stay the server's**: an unknown address under
 *   them is the ordinary JSON `404`, never the page.
 */

export interface WebAppOptions {
  /** The web app's build output: a directory holding `index.html` and `assets/`. */
  readonly root: string
}

/** Paths the server answers itself; the same list Vite proxies to it (`apps/web/vite.config.ts`). */
const SERVER_PREFIXES = [
  '/api/',
  '/s/',
  '/preview/',
  '/link-previews/',
  '/robots.txt',
  '/healthz',
  '/readyz',
]

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
}

const IMMUTABLE = 'public, max-age=31536000, immutable'

function ownedByServer(url: string): boolean {
  const path = url.replace(/\?.*/su, '')
  return path === '/api' || SERVER_PREFIXES.some((prefix) => path.startsWith(prefix))
}

function wantsPage(request: FastifyRequest): boolean {
  return !ownedByServer(request.url) && (request.headers.accept ?? '').includes('text/html')
}

export async function registerWebApp(app: FastifyInstance, options: WebAppOptions): Promise<void> {
  const page = await readFile(join(options.root, 'index.html'), 'utf8').catch(() => {
    throw new Error(
      `WEB_ROOT is "${options.root}", which holds no index.html: build the web app ` +
        '(pnpm --filter @quill/web build) and point WEB_ROOT at apps/web/dist',
    )
  })
  const assetsDirectory = join(options.root, 'assets')
  const assets = new Map<string, string>()
  for (const entry of await readdir(assetsDirectory, { withFileTypes: true }).catch(() => [])) {
    const type = CONTENT_TYPES[extname(entry.name)]
    if (entry.isFile() && type !== undefined) assets.set(entry.name, type)
  }

  app.route({
    method: ['GET', 'HEAD'],
    url: '/assets/:name',
    handler(request: FastifyRequest<{ Params: { name: string } }>, reply: FastifyReply) {
      const type = assets.get(request.params.name)
      if (type === undefined) return reply.callNotFound()
      return reply
        .header('content-type', type)
        .header('cache-control', IMMUTABLE)
        .send(
          request.method === 'HEAD'
            ? undefined
            : createReadStream(join(assetsDirectory, request.params.name)),
        )
    },
  })

  app.route({
    method: ['GET', 'HEAD'],
    url: '/*',
    handler(request, reply) {
      if (!wantsPage(request)) return reply.callNotFound()
      const nonce = reply.cspNonce.script
      return reply
        .header('content-type', 'text/html; charset=utf-8')
        .header('cache-control', 'no-cache')
        .send(
          request.method === 'HEAD'
            ? undefined
            : page.replaceAll('<script', `<script nonce="${nonce}"`),
        )
    },
  })
}
