import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { nodeVersionProblems } from './check-node-version.ts'

/** A file at the repository's root, by its path. */
function read(path: string): string {
  return readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
}

const DOCKERFILE = 'FROM scratch\nARG NODE_VERSION=26\nARG ALPINE_VERSION=3.25\n'

describe('nodeVersionProblems', () => {
  it('accepts one LTS major named in both places', () => {
    expect(nodeVersionProblems({ nodeVersionFile: '26\n', dockerfile: DOCKERFILE })).toEqual([])
  })

  it('reads a full version in .node-version by its major', () => {
    expect(nodeVersionProblems({ nodeVersionFile: 'v26.15.0\n', dockerfile: DOCKERFILE })).toEqual(
      [],
    )
  })

  it('refuses development and CI on a different major from the image', () => {
    expect(nodeVersionProblems({ nodeVersionFile: '24\n', dockerfile: DOCKERFILE })).toEqual([
      '.node-version names Node 24 but the Dockerfile builds on Node 26: CI would test a Node the image does not ship',
    ])
  })

  it('refuses an odd major, which never becomes LTS (ADR-025)', () => {
    const dockerfile = DOCKERFILE.replace('=26', '=27')
    expect(nodeVersionProblems({ nodeVersionFile: '27\n', dockerfile })).toEqual([
      'Node 27 is an odd-numbered release, which never becomes LTS (ADR-025)',
    ])
  })

  it('says so when either file names no version', () => {
    expect(
      nodeVersionProblems({ nodeVersionFile: 'lts/*\n', dockerfile: 'FROM scratch\n' }),
    ).toEqual([
      '.node-version names no Node version',
      'the Dockerfile has no ARG NODE_VERSION=<major>',
    ])
  })

  it('holds for the repository as it is', () => {
    expect(
      nodeVersionProblems({
        nodeVersionFile: read('.node-version'),
        dockerfile: read('Dockerfile'),
      }),
    ).toEqual([])
  })
})
