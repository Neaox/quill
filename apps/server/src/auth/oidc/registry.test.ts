import { describe, expect, it } from 'vitest'
import { createFakeClock } from '@quill/application/test-support'

import {
  createIdentityProviderRegistry,
  oidcCallbackUrl,
  outboundClientFactory,
} from './registry.ts'
import type { OutboundClientFactory } from './discovery.ts'
import type { OidcProviderConfig } from './provider-config.ts'
import type { SecretResolver } from '../../infrastructure/secrets/resolve-secret.ts'

const CLOCK = createFakeClock(new Date('2026-01-01T00:00:00.000Z'))

/** Never actually resolved in this file: nothing here drives a token exchange. */
const UNUSED_SECRET_RESOLVER: SecretResolver = {
  async resolve() {
    throw new Error('not exercised by registry.test.ts')
  },
}

/** A client factory that records which hosts it was built for, and answers nothing useful otherwise. */
function recordingClientFactory(into: string[]): OutboundClientFactory {
  return (hosts) => {
    into.push(...hosts)
    return {
      async get() {
        return { status: 503, body: '' }
      },
      async post() {
        return { status: 503, body: '' }
      },
    }
  }
}

function provider(id: string, displayName: string): OidcProviderConfig {
  return {
    id,
    displayName,
    preset: 'generic',
    issuer: `https://${id}.example.com`,
    clientId: 'client',
    clientSecretName: `oidc/${id}/client-secret`,
    scopes: ['openid'],
    claims: { email: 'email', emailVerified: 'email_verified', displayName: 'name', groups: null },
    authorizationParameters: {},
    claimChecks: [],
    allowSignUp: true,
    allowLinking: true,
    groupPolicy: { map: new Map(), required: [], grants: new Map() },
  }
}

function registryOf(...providers: readonly OidcProviderConfig[]) {
  return createIdentityProviderRegistry({
    providers,
    appUrl: 'https://docs.example.com',
    createClient: outboundClientFactory,
    clock: CLOCK,
    secretResolver: UNUSED_SECRET_RESOLVER,
  })
}

describe('the identity provider registry', () => {
  it('lists providers in configuration order, which is the order the page shows them', () => {
    const registry = registryOf(provider('entra', 'Microsoft'), provider('google', 'Google'))

    expect(
      registry.list().map((entry) => ({ id: entry.id, displayName: entry.displayName })),
    ).toEqual([
      { id: 'entra', displayName: 'Microsoft' },
      { id: 'google', displayName: 'Google' },
    ])
  })

  it('finds one by id, and nothing for an id nobody configured', () => {
    const registry = registryOf(provider('entra', 'Microsoft'))

    expect(registry.find('entra')?.displayName).toBe('Microsoft')
    expect(registry.find('okta')).toBeUndefined()
  })

  it('is empty on an instance with no providers', () => {
    expect(registryOf().list()).toEqual([])
  })

  it('hands each provider its own callback URL', () => {
    expect(oidcCallbackUrl('https://docs.example.com', 'entra')).toBe(
      'https://docs.example.com/api/auth/oidc/entra/callback',
    )
  })

  it('escapes an id in the callback URL rather than trusting it to be a path segment', () => {
    expect(oidcCallbackUrl('https://docs.example.com', 'a/b')).toBe(
      'https://docs.example.com/api/auth/oidc/a%2Fb/callback',
    )
  })

  /**
   * M2 of the PR #13 review: `devLoopbackClient` must divert only a provider
   * whose own issuer is `http:`, never one that is `https:` — a dev box with
   * both the e2e fake and a real Entra provider configured must not send the
   * real provider's discovery, JWKS, or token-exchange traffic (carrying its
   * client secret) to whatever is listening on loopback.
   */
  it('sends only an http-issuer provider through the loopback client, never an https one', async () => {
    const calledWith = { safe: [] as string[], loopback: [] as string[] }
    const httpsProvider = provider('entra', 'Microsoft')
    const httpProvider = { ...provider('fake', 'Fake'), issuer: 'http://fake.example.test' }
    const registry = createIdentityProviderRegistry({
      providers: [httpsProvider, httpProvider],
      appUrl: 'https://docs.example.com',
      createClient: recordingClientFactory(calledWith.safe),
      devLoopbackClient: recordingClientFactory(calledWith.loopback),
      clock: CLOCK,
      secretResolver: UNUSED_SECRET_RESOLVER,
    })

    await registry.find('entra')?.start()
    await registry.find('fake')?.start()

    expect(calledWith.safe).toContain('entra.example.com')
    expect(calledWith.safe).not.toContain('fake.example.test')
    expect(calledWith.loopback).toContain('fake.example.test')
    expect(calledWith.loopback).not.toContain('entra.example.com')
  })

  it('never diverts anything when no loopback client is given, whatever a provider’s issuer is', async () => {
    const safe: string[] = []
    const registry = createIdentityProviderRegistry({
      providers: [{ ...provider('fake', 'Fake'), issuer: 'http://fake.example.test' }],
      appUrl: 'https://docs.example.com',
      createClient: recordingClientFactory(safe),
      clock: CLOCK,
      secretResolver: UNUSED_SECRET_RESOLVER,
    })

    await registry.find('fake')?.start()

    expect(safe).toContain('fake.example.test')
  })
})

describe('outboundClientFactory', () => {
  it('is the SSRF-safe client, bound to the hosts it was given', async () => {
    const client = outboundClientFactory(['sso.example.com'])

    await expect(client.get({ url: 'https://elsewhere.example/' })).rejects.toThrow(
      'not an allowed outbound host',
    )
    await expect(
      client.post({
        url: 'https://elsewhere.example/token',
        body: '',
        contentType: 'application/x-www-form-urlencoded',
      }),
    ).rejects.toThrow('not an allowed outbound host')
  })
})
