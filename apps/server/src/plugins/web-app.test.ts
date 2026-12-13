import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import fastify from 'fastify'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { registerErrorHandler } from './error-handler.ts'
import { registerSecurityHeaders } from './security-headers.ts'
import { registerWebApp } from './web-app.ts'

/**
 * The built web app, served by the server itself (quill-plan.md §25: one
 * image holds the server and the built web app), under the same strict,
 * nonce-based policy as everything else the server answers.
 */

const INDEX = `<!doctype html>
<html lang="en">
  <head>
    <script>
      ;(function () { document.documentElement.dataset.ready = 'yes' })()
    </script>
    <script type="module" crossorigin src="/assets/index-abc123.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-def456.css">
  </head>
  <body><div id="root"></div></body>
</html>
`

let root: string
let app: FastifyInstance

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'quill-web-app-'))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'index.html'), INDEX)
  await writeFile(join(root, 'assets', 'index-abc123.js'), 'console.log("app")')
  await writeFile(join(root, 'assets', 'index-def456.css'), 'body{}')
  await writeFile(join(root, 'assets', 'figtree-latin-wght-normal-1a2b.woff2'), 'font')
  await writeFile(join(root, 'assets', 'index-abc123.js.map'), '{}')
  await mkdir(join(root, 'assets', 'nested'))
  await writeFile(join(root, 'secret.txt'), 'not served')

  app = fastify({ logger: false })
  registerErrorHandler(app)
  registerSecurityHeaders(app, { https: true, serveApiDocs: false })
  await registerWebApp(app, { root })
  app.get('/api/thing', async () => ({ ok: true }))
  await app.ready()
})

afterAll(async () => {
  await app.close()
  await rm(root, { recursive: true, force: true })
})

const html = { accept: 'text/html,application/xhtml+xml' }

describe('registerWebApp', () => {
  it('answers an address of the app with its page, the inline script carrying this response’s nonce', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/w/engineering/d/runbook-k7m3q9v2xd',
      headers: html,
    })

    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(response.headers['cache-control']).toBe('no-cache')
    const nonce = /'nonce-([^']+)'/u.exec(String(response.headers['content-security-policy']))?.[1]
    expect(nonce).toBeDefined()
    expect(response.body).toContain(`<script nonce="${nonce}">`)
    expect(response.body).toContain(
      `<script nonce="${nonce}" type="module" crossorigin src="/assets/index-abc123.js">`,
    )
  })

  it('mints a fresh nonce for every page', async () => {
    const first = await app.inject({ method: 'GET', url: '/', headers: html })
    const second = await app.inject({ method: 'GET', url: '/', headers: html })

    expect(first.body).not.toBe(second.body)
  })

  it('serves a built asset as immutable, with its type', async () => {
    const script = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' })
    const font = await app.inject({
      method: 'GET',
      url: '/assets/figtree-latin-wght-normal-1a2b.woff2',
    })

    expect(script.statusCode).toBe(200)
    expect(script.body).toBe('console.log("app")')
    expect(script.headers['content-type']).toBe('text/javascript; charset=utf-8')
    expect(script.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(script.headers['x-content-type-options']).toBe('nosniff')
    expect(font.headers['content-type']).toBe('font/woff2')
  })

  it('answers HEAD for an asset with its headers and no body', async () => {
    const response = await app.inject({ method: 'HEAD', url: '/assets/index-def456.css' })

    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toBe('text/css; charset=utf-8')
    expect(response.body).toBe('')
  })

  it('serves only the files the build wrote under assets, never a path out of them', async () => {
    for (const url of [
      '/assets/missing-000000.js',
      '/assets/index-abc123.js.map',
      '/assets/nested',
      '/assets/../secret.txt',
      '/assets/..%2fsecret.txt',
      '/assets/%2e%2e/secret.txt',
      '/secret.txt',
    ]) {
      const response = await app.inject({ method: 'GET', url })
      expect({ url, status: response.statusCode }).toEqual({ url, status: 404 })
      expect(response.body).not.toContain('not served')
    }
  })

  it('answers HEAD for a page with its headers and no body', async () => {
    const response = await app.inject({ method: 'HEAD', url: '/w/engineering', headers: html })

    expect(response.statusCode).toBe(200)
    expect(response.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(response.body).toBe('')
  })

  it('leaves the server’s own addresses to the server, whatever the query: an unknown API path is still JSON', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/nothing', headers: html })

    expect(response.statusCode).toBe(404)
    expect(response.json()).toMatchObject({ error: { code: 'not_found' } })
    expect((await app.inject({ method: 'GET', url: '/api/thing' })).json()).toEqual({ ok: true })
    const bare = await app.inject({ method: 'GET', url: '/api?from=/w', headers: html })
    expect(bare.headers['content-type']).toContain('application/json')
  })

  it('answers the page only to a browser asking for one, with GET or HEAD', async () => {
    const json = await app.inject({
      method: 'GET',
      url: '/w/engineering',
      headers: { accept: 'application/json' },
    })
    const post = await app.inject({ method: 'POST', url: '/w/engineering', headers: html })

    expect(json.statusCode).toBe(404)
    expect(post.statusCode).toBe(404)
  })
})

describe('registerWebApp with no build', () => {
  it('refuses to start when the directory holds no index.html', async () => {
    const empty = await mkdtemp(join(tmpdir(), 'quill-web-app-empty-'))
    const bare = fastify({ logger: false })
    try {
      await expect(registerWebApp(bare, { root: empty })).rejects.toThrow(/WEB_ROOT/)
    } finally {
      await bare.close()
      await rm(empty, { recursive: true, force: true })
    }
  })
})
