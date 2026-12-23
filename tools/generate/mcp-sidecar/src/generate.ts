#!/usr/bin/env bun
/**
 * Builds what the desktop app runs OpenPencil's MCP server from: the Bun runtime as a sidecar
 * (`bundle.externalBin` in `desktop/tauri.conf.json`) and the server's JavaScript as a resource,
 * for a Rust target: `--target`, the one a `tauri build` runs for, or this machine's. Tauri needs
 * both for every Cargo command on the desktop crate, so CI and local checks run this first, as
 * they generate the icons.
 *
 * The two stay separate because `bun build --compile` appends the program to the runtime, which
 * the AppImage bundler's `strip` removes, leaving a plain Bun in the package.
 */
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'

import * as v from 'valibot'

import { bundledNotices } from '#vite-config/third-party-notices'

import { resolveWorkspaceRoot, runCommand } from '@open-pencil/package-artifacts-tools'

const root = await resolveWorkspaceRoot(import.meta.dir)
const binaries = join(root, 'desktop/binaries')
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000

/** What the npm registry says about one published version. */
const releaseSchema = v.object({
  dist: v.object({ tarball: v.pipe(v.string(), v.url()), integrity: v.string() })
})

/** The npm package of the Bun runtime for each Rust target; x64 ones run without AVX2. */
const RUNTIMES: Record<string, string> = {
  'aarch64-apple-darwin': 'bun-darwin-aarch64',
  'x86_64-apple-darwin': 'bun-darwin-x64-baseline',
  'aarch64-pc-windows-msvc': 'bun-windows-aarch64',
  'x86_64-pc-windows-msvc': 'bun-windows-x64-baseline',
  'aarch64-unknown-linux-gnu': 'bun-linux-aarch64',
  'x86_64-unknown-linux-gnu': 'bun-linux-x64-baseline'
}

/** Imports the workspace's sources make that only a Vite or tsdown build resolves. */
const workspaceImports: Bun.BunPlugin = {
  name: 'open-pencil-workspace-imports',
  setup(build) {
    // Its Node entry reads its data through `createRequire`, which a bundle does not follow.
    build.onResolve({ filter: /^css-tree$/ }, ({ importer }) => ({
      path: Bun.resolveSync('css-tree/dist/csstree.esm', dirname(importer))
    }))
    build.onResolve({ filter: /\?raw$/ }, ({ path, importer }) => ({
      path: Bun.resolveSync(path.slice(0, -'?raw'.length), dirname(importer)),
      namespace: 'raw-text'
    }))
    build.onLoad({ filter: /.*/, namespace: 'raw-text' }, async ({ path }) => ({
      contents: await Bun.file(path).text(),
      loader: 'text'
    }))
  }
}

function hostTarget(): string {
  const { stdout } = Bun.spawnSync(['rustc', '--print', 'host-tuple'])
  return stdout.toString().trim()
}

/** Bundles the server into `outdir`, and returns the files it compiled in. */
async function bundleServer(outdir: string): Promise<string[]> {
  await rm(outdir, { recursive: true, force: true })
  const result = await Bun.build({
    // The engine's layout module loads its WebAssembly from beside itself as the server imports it.
    entrypoints: [
      join(root, 'packages/mcp/src/index.ts'),
      join(root, 'packages/taffy/dist/taffy.wasm')
    ],
    outdir,
    target: 'bun',
    // Its `paths` resolve the workspace's packages to their sources, so none needs building first.
    tsconfig: join(root, 'tsconfig.json'),
    loader: { '.wasm': 'file' },
    naming: { entry: '[name].[ext]', asset: '[name].[ext]' },
    minify: true,
    metafile: true,
    plugins: [workspaceImports]
  })
  // An empty configuration keeps the runtime from loading the person's or the folder's own.
  await writeFile(join(outdir, 'bunfig.toml'), '')
  return Object.keys(result.metafile?.inputs ?? {})
}

async function download(url: string): Promise<Response> {
  const response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response
}

/**
 * Fetches the official runtime of this Bun's version for `name` from npm, checked against the
 * registry's digest; this machine's own `bun` may be a distribution's, linked against its
 * libraries. A runtime already fetched for this version is kept.
 */
async function fetchRuntime(name: string, outfile: string, windows: boolean): Promise<void> {
  const spec = `@oven/${name}@${Bun.version}`
  const stamp = `${outfile}.version`
  if ((await Bun.file(outfile).exists()) && (await Bun.file(stamp).exists())) {
    if ((await Bun.file(stamp).text()) === spec) return
  }

  const metadata = await download(`https://registry.npmjs.org/@oven/${name}/${Bun.version}`)
  const { dist } = v.parse(releaseSchema, await metadata.json())
  const tarball = await (await download(dist.tarball)).arrayBuffer()
  const digest = new Bun.CryptoHasher('sha512').update(tarball).digest('base64')
  if (`sha512-${digest}` !== dist.integrity) throw new Error(`${spec} does not match its digest`)

  const scratch = await mkdtemp(join(tmpdir(), 'open-pencil-bun-'))
  try {
    await writeFile(join(scratch, 'runtime.tgz'), new Uint8Array(tarball))
    await runCommand({
      command: 'tar',
      args: ['-xzf', 'runtime.tgz'],
      cwd: scratch,
      timeoutMs: DOWNLOAD_TIMEOUT_MS
    })
    await copyFile(join(scratch, 'package/bin', windows ? 'bun.exe' : 'bun'), outfile)
    await chmod(outfile, 0o755)
    await writeFile(stamp, spec)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
}

const { values } = parseArgs({ options: { target: { type: 'string' } } })
const target = values.target ?? process.env.TAURI_ENV_TARGET_TRIPLE ?? hostTarget()
const runtime = RUNTIMES[target]
if (!runtime) throw new Error(`No Bun runtime for the Rust target "${target}"`)

const windows = target.includes('windows')
await mkdir(binaries, { recursive: true })
const modules = await bundleServer(join(binaries, 'mcp-server'))
await fetchRuntime(
  runtime,
  join(binaries, `openpencil-mcp-runtime-${target}${windows ? '.exe' : ''}`),
  windows
)

const notices = join(root, 'desktop/generated/THIRD-PARTY-NOTICES-MCP.md')
await mkdir(dirname(notices), { recursive: true })
await writeFile(notices, bundledNotices(root, modules))
console.log(`Built the MCP server for ${target}`)
