import { expect, test } from 'bun:test'

import {
  classifyPaths,
  ALWAYS_JOBS,
  CODE_JOBS,
  DOCS_JOB,
  gateErrors,
  RUST_JOBS,
  touchesRust,
  type ChangeScope,
  type JobStatus
} from '#ci/policy'

const documentation = [
  'README.md',
  'AGENTS.md',
  'CHANGELOG.md',
  'changes/README.md',
  'changes/1095/added.md',
  'packages/vue/README.md',
  'packages/core/README.md',
  'packages/core/AGENTS.md',
  'src/AGENTS.md',
  'tests/AGENTS.md',
  'tools/AGENTS.md',
  'packages/docs/developers/sdk/api/components/bindable-value.md',
  'packages/docs/public/logo.svg',
  'skills/open-pencil/SKILL.md',
  'skills/open-pencil/references/design-authoring.md',
  'openspec/proposal.md'
]
const code = [
  'src/app/ai/chat/system-prompt.md',
  'packages/design-jsx/src/reference/authoring.md',
  'packages/core/src/README.md',
  'packages/core/README.md.ts',
  'packages/core/instructions.md',
  'src/app/agents.md',
  'packages/core/src/AGENTS.md.ts',
  'packages/docs/.vitepress/config.ts',
  'packages/docs/demo.vue',
  'skills/open-pencil/scripts/create.ts',
  'changes/1095/notes.txt',
  'package.json',
  'bun.lock',
  '.github/workflows/ci.yml',
  'new-domain/instructions.md',
  'src/editor.ts'
]

test.each(documentation)('docs-only path: %s', (path) => {
  expect(classifyPaths([path])).toBe('docs')
})
test.each(code)('code or unknown path: %s', (path) => {
  expect(classifyPaths([path])).toBe('code')
  expect(classifyPaths([...documentation, path])).toBe('code')
})
test('package READMEs and public guides share the docs-only route', () => {
  expect(
    classifyPaths(['packages/vue/README.md', 'packages/docs/developers/sdk/getting-started.md'])
  ).toBe('docs')
})
test('an empty diff fails safe to the full suites', () => {
  expect(classifyPaths([])).toBe('code')
})
test('both sides of a rename affect classification', () => {
  expect(classifyPaths(['src/prompt.md', 'packages/docs/prompt.md'])).toBe('code')
  expect(classifyPaths(['packages/docs/old.md', 'packages/docs/new.md'])).toBe('docs')
})

const RUST_INPUTS = ['Cargo.lock', 'desktop/', 'packages/fig/crate/', 'packages/fig/package.json']

test('changes that reach the Rust inputs run the Rust jobs', () => {
  expect(touchesRust(['desktop/src/menu/mod.rs'], RUST_INPUTS)).toBe(true)
  expect(touchesRust(['src/editor.ts', 'Cargo.lock'], RUST_INPUTS)).toBe(true)
  expect(touchesRust(['packages/fig/package.json'], RUST_INPUTS)).toBe(true)
  // Rust sources and Cargo manifests count wherever they are.
  expect(touchesRust(['packages/new/crate/src/lib.rs'], RUST_INPUTS)).toBe(true)
  expect(touchesRust(['packages/new/crate/Cargo.toml'], RUST_INPUTS)).toBe(true)
  // So does the configuration Rust tools read.
  expect(touchesRust(['clippy.toml'], RUST_INPUTS)).toBe(true)
  expect(touchesRust(['.clippy.toml'], RUST_INPUTS)).toBe(true)
  expect(touchesRust(['packages/new/deny.toml'], RUST_INPUTS)).toBe(true)
  expect(touchesRust(['desktop/rustfmt.toml'], RUST_INPUTS)).toBe(true)
})
test('changes outside the Rust inputs skip the Rust jobs', () => {
  expect(touchesRust(['src/editor.ts', 'packages/fig/src/read.ts'], RUST_INPUTS)).toBe(false)
  expect(touchesRust(['bun.lock'], RUST_INPUTS)).toBe(false)
  // A directory input covers only paths below it, not a sibling sharing its prefix.
  expect(touchesRust(['desktop-extra/index.ts'], RUST_INPUTS)).toBe(false)
})
test('empty diffs and unreadable Rust inputs fail safe to the Rust jobs', () => {
  expect(touchesRust([], RUST_INPUTS)).toBe(true)
  expect(touchesRust(['src/editor.ts'], 'all')).toBe(true)
})

function selectedJobs(scope: 'docs' | 'code', rust = true): string[] {
  if (scope === 'docs') return [DOCS_JOB]
  return rust ? [...CODE_JOBS, ...RUST_JOBS] : [...CODE_JOBS]
}

function results(scope: ChangeScope, rust = scope === 'code') {
  const runsCode = scope === 'code'
  const statuses: Record<string, JobStatus> = {
    changes: { result: 'success', outputs: { scope, rust: String(rust) } },
    ...Object.fromEntries(ALWAYS_JOBS.map((job) => [job, { result: 'success' }])),
    [DOCS_JOB]: { result: scope === 'docs' ? 'success' : 'skipped' },
    ...Object.fromEntries(
      CODE_JOBS.map((job) => [job, { result: runsCode ? 'success' : 'skipped' }])
    ),
    ...Object.fromEntries(
      RUST_JOBS.map((job) => [job, { result: runsCode && rust ? 'success' : 'skipped' }])
    )
  }
  return statuses
}

test.each(['docs', 'code', 'verified'] as const)(
  'accepts only appropriate successful checks for %s',
  (scope) => {
    expect(gateErrors(results(scope))).toEqual([])
  }
)

test.each(['failure', 'cancelled', 'skipped'] as const)(
  'rejects %s detection and required checks',
  (result) => {
    for (const scope of ['docs', 'code'] as const) {
      expect(gateErrors({ ...results(scope), changes: { result } })).not.toEqual([])
      for (const job of [...ALWAYS_JOBS, ...selectedJobs(scope)]) {
        expect(gateErrors({ ...results(scope), [job]: { result } })).not.toEqual([])
      }
    }
  }
)

test('missing jobs or outputs cannot pass', () => {
  expect(gateErrors({})).not.toEqual([])
  expect(gateErrors({ ...results('docs'), changes: { result: 'success' } })).not.toEqual([])
  expect(
    gateErrors({
      ...results('docs'),
      changes: { result: 'success', outputs: { scope: 'unknown' } }
    })
  ).not.toEqual([])
  for (const scope of ['docs', 'code'] as const) {
    for (const job of [...ALWAYS_JOBS, ...selectedJobs(scope)]) {
      const incomplete = Object.fromEntries(
        Object.entries(results(scope)).filter(([name]) => name !== job)
      )
      expect(gateErrors(incomplete)).not.toEqual([])
    }
  }
})

test('code that does not reach Rust skips the Rust jobs, and requires them when it does', () => {
  expect(gateErrors(results('code', false))).toEqual([])
  for (const job of RUST_JOBS) {
    expect(gateErrors({ ...results('code', false), [job]: { result: 'success' } })).not.toEqual([])
    expect(gateErrors({ ...results('code', true), [job]: { result: 'skipped' } })).not.toEqual([])
  }
})

test('code routing without a Rust decision cannot pass', () => {
  const statuses = results('code')
  expect(
    gateErrors({ ...statuses, changes: { result: 'success', outputs: { scope: 'code' } } })
  ).not.toEqual([])
})

test('docs routing rejects unexpected execution of test suites', () => {
  for (const job of [...CODE_JOBS, ...RUST_JOBS]) {
    expect(gateErrors({ ...results('docs'), [job]: { result: 'success' } })).not.toEqual([])
  }
})

test('a verified tree runs only the checks every change runs', () => {
  for (const job of [...CODE_JOBS, ...RUST_JOBS, DOCS_JOB]) {
    expect(gateErrors({ ...results('verified'), [job]: { result: 'success' } })).not.toEqual([])
  }
  for (const job of ALWAYS_JOBS) {
    expect(gateErrors({ ...results('verified'), [job]: { result: 'skipped' } })).not.toEqual([])
  }
})
