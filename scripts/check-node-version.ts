/**
 * Fails when development and CI would run a different Node from the one the
 * container image ships, or when that Node is not an LTS line.
 *
 * `.node-version` is what developers' version managers and CI's setup-node
 * read; the Dockerfile's `ARG NODE_VERSION` is what the image is built on. A
 * Dockerfile cannot read a file from the build context before its first
 * stage, so the major is written in both places, Renovate moves both in one
 * pull request (`renovate.json`), and this check holds them together.
 *
 * Usage: node scripts/check-node-version.ts
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export interface NodeVersionFiles {
  /** The text of `.node-version`. */
  readonly nodeVersionFile: string
  /** The text of the Dockerfile. */
  readonly dockerfile: string
}

function majorOf(pattern: RegExp, text: string): number | null {
  const match = pattern.exec(text)
  return match?.[1] === undefined ? null : Number(match[1])
}

/** What is wrong with the two files together; empty when they agree on one LTS major. */
export function nodeVersionProblems(files: NodeVersionFiles): string[] {
  const pinned = majorOf(/^\s*v?(\d+)(?:\.\d+){0,2}\s*$/u, files.nodeVersionFile)
  const built = majorOf(/^ARG NODE_VERSION=(\d+)\s*$/mu, files.dockerfile)
  const problems: string[] = []
  if (pinned === null) problems.push('.node-version names no Node version')
  if (built === null) problems.push('the Dockerfile has no ARG NODE_VERSION=<major>')
  if (pinned === null || built === null) return problems

  if (pinned !== built) {
    problems.push(
      `.node-version names Node ${pinned} but the Dockerfile builds on Node ${built}: ` +
        'CI would test a Node the image does not ship',
    )
  } else if (built % 2 === 1) {
    problems.push(`Node ${built} is an odd-numbered release, which never becomes LTS (ADR-025)`)
  }
  return problems
}

function main(): void {
  const root = process.cwd()
  const problems = nodeVersionProblems({
    nodeVersionFile: readFileSync(join(root, '.node-version'), 'utf8'),
    dockerfile: readFileSync(join(root, 'Dockerfile'), 'utf8'),
  })
  if (problems.length === 0) {
    console.log('check:node-version: .node-version and the Dockerfile agree on an LTS Node.')
    return
  }
  for (const problem of problems) console.error(`check:node-version: ${problem}`)
  process.exitCode = 1
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
}
