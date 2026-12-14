import { beforeEach, describe, expect, it } from 'vitest'
import { createInMemoryUnitOfWork } from '@quill/application/test-support'
import type { InMemoryUnitOfWork } from '@quill/application/test-support'
import { groupId, unitId } from '@quill/domain'

import { createFakeClock, createFakeIdGenerator } from '../test-support/fakes.ts'
import { ensureGroupGrants } from './group-grants.ts'

const NOW = new Date('2026-01-01T00:00:00.000Z')

let uow: InMemoryUnitOfWork

function deps() {
  return { uow, clock: createFakeClock(NOW), ids: createFakeIdGenerator() }
}

async function makeGroup(id: string, name: string) {
  await uow.repos.groups.create({
    id: groupId(id),
    unitId: unitId('00000000-0000-4000-8000-000000000001'),
    parentGroupId: null,
    name,
    now: NOW,
  })
}

async function instanceGrants() {
  return uow.repos.grants.listForScope('instance', null)
}

beforeEach(() => {
  uow = createInMemoryUnitOfWork()
})

describe('ensureGroupGrants', () => {
  it('does nothing when no group is named', async () => {
    await makeGroup('00000000-0000-4000-8000-0000000000a1', 'Staff')

    expect(await ensureGroupGrants(deps(), new Map())).toEqual({ granted: [], unmatched: [] })
    expect(await instanceGrants()).toEqual([])
  })

  it('gives a group its role over the instance', async () => {
    await makeGroup('00000000-0000-4000-8000-0000000000a1', 'Staff')

    const outcome = await ensureGroupGrants(deps(), new Map([['Staff', 'viewer']]))

    expect(outcome).toEqual({ granted: ['Staff'], unmatched: [] })
    expect(await instanceGrants()).toMatchObject([
      {
        principalKind: 'group',
        principalId: '00000000-0000-4000-8000-0000000000a1',
        role: 'viewer',
        effect: 'allow',
      },
    ])
  })

  it('makes no second grant on the next boot', async () => {
    await makeGroup('00000000-0000-4000-8000-0000000000a1', 'Staff')
    await ensureGroupGrants(deps(), new Map([['Staff', 'viewer']]))

    const outcome = await ensureGroupGrants(deps(), new Map([['Staff', 'viewer']]))

    expect(outcome.granted).toEqual([])
    expect(await instanceGrants()).toHaveLength(1)
  })

  it('keeps a higher role an administrator gave by hand', async () => {
    await makeGroup('00000000-0000-4000-8000-0000000000a1', 'Staff')
    await ensureGroupGrants(deps(), new Map([['Staff', 'editor']]))

    await ensureGroupGrants(deps(), new Map([['Staff', 'viewer']]))

    expect(await instanceGrants()).toMatchObject([{ role: 'editor' }])
  })

  it('raises a lower role', async () => {
    await makeGroup('00000000-0000-4000-8000-0000000000a1', 'Staff')
    await ensureGroupGrants(deps(), new Map([['Staff', 'viewer']]))

    const outcome = await ensureGroupGrants(deps(), new Map([['Staff', 'editor']]))

    expect(outcome.granted).toEqual(['Staff'])
    expect((await instanceGrants()).map((grant) => grant.role)).toContain('editor')
  })

  it('reports a name that matches no group or two groups, and grants neither', async () => {
    await makeGroup('00000000-0000-4000-8000-0000000000a1', 'Twin')
    await makeGroup('00000000-0000-4000-8000-0000000000a2', 'Twin')

    const outcome = await ensureGroupGrants(
      deps(),
      new Map([
        ['Twin', 'viewer'],
        ['Missing', 'viewer'],
      ]),
    )

    expect(outcome).toEqual({ granted: [], unmatched: ['Twin', 'Missing'] })
    expect(await instanceGrants()).toEqual([])
  })
})
