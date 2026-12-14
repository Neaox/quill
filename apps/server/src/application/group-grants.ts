import { createGrant } from '@quill/application'
import type { Clock, IdGenerator, UnitOfWork } from '@quill/application'
import { roleAtLeast } from '@quill/domain'

import type { GroupGrantRole } from '../auth/oidc/provider-config.ts'

/**
 * Gives a group a role over the whole instance, so a group the sign-in
 * provider fills (staff, say) reads what it should without an administrator
 * granting it by hand after every deploy (`OIDC_<ID>_GROUP_GRANTS`).
 *
 * Run once at boot, and only ever adds:
 *
 * - a group no row or two rows name gets nothing, and is answered so the
 *   caller can warn, the same rule as `GROUP_MAP`;
 * - a grant is not made when the group already holds that role or a higher one
 *   at instance scope, so a grant an administrator raised by hand is kept;
 * - nothing is removed or lowered: taking access away is an administrator's
 *   decision, made where grants are managed.
 *
 * The roles stop at editor (`GROUP_GRANT_ROLES`): instance administration is a
 * decision made in the product, never by an environment variable.
 */

export interface GroupGrantsDependencies {
  readonly uow: UnitOfWork
  readonly clock: Clock
  readonly ids: IdGenerator
}

export interface GroupGrantsOutcome {
  readonly granted: readonly string[]
  /** Names that matched no group, or more than one. */
  readonly unmatched: readonly string[]
}

export async function ensureGroupGrants(
  deps: GroupGrantsDependencies,
  wanted: ReadonlyMap<string, GroupGrantRole>,
): Promise<GroupGrantsOutcome> {
  if (wanted.size === 0) return { granted: [], unmatched: [] }
  const [groups, instanceGrants] = await deps.uow.run((tx) =>
    Promise.all([tx.groups.list(), tx.grants.listForScope('instance', null)]),
  )
  const named = Object.groupBy(groups, (group) => group.name)
  const granted: string[] = []
  const unmatched: string[] = []
  const missing: {
    readonly name: string
    readonly groupId: string
    readonly role: GroupGrantRole
  }[] = []
  for (const [name, role] of wanted) {
    const matches = named[name] ?? []
    const [group] = matches
    if (group === undefined || matches.length > 1) {
      unmatched.push(name)
      continue
    }
    const held = instanceGrants.some(
      (grant) =>
        grant.principalKind === 'group' &&
        grant.principalId === group.id &&
        grant.effect === 'allow' &&
        roleAtLeast(grant.role, role),
    )
    if (!held) missing.push({ name, groupId: group.id, role })
  }
  await Promise.all(
    missing.map(async ({ name, groupId, role }) => {
      await createGrant(deps, {
        principalKind: 'group',
        principalId: groupId,
        scopeKind: 'instance',
        scopeId: null,
        role,
        effect: 'allow',
        createdBy: null,
      })
      granted.push(name)
    }),
  )
  return { granted: granted.toSorted(), unmatched }
}
