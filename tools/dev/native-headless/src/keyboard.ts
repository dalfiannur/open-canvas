import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { awaitLine } from './output'

const SOURCES = join(import.meta.dir, '..', 'keyboard')
const PROTOCOL = 'virtual-keyboard-unstable-v1'
const STARTUP_TIMEOUT_MS = 10_000

const TOOLS_HINT =
  'Needs a C compiler, wayland-scanner, pkg-config, and the wayland-client and xkbcommon development files (Ubuntu: build-essential libwayland-bin libwayland-dev libxkbcommon-dev pkg-config).'

function run(command: string[], cwd?: string): string {
  const result = Bun.spawnSync(command, { cwd, stdout: 'pipe', stderr: 'pipe' })
  if (!result.success) {
    throw new Error(`${command.join(' ')} failed:\n${result.stderr.toString()}\n${TOOLS_HINT}`)
  }
  return result.stdout.toString()
}

/** Where the compiled keyboard lives: named by its sources, so an edit builds it again. */
function binaryPath(): string {
  const hash = Bun.hash(
    readFileSync(join(SOURCES, 'keyboard.c'), 'utf8') +
      readFileSync(join(SOURCES, `${PROTOCOL}.xml`), 'utf8')
  ).toString(16)
  return join(tmpdir(), `openpencil-native-headless-${hash}`, 'keyboard')
}

/** Compiles the keyboard client, unless a build of these sources is already there. */
export function buildKeyboard(): string {
  const binary = binaryPath()
  if (existsSync(binary)) return binary

  const work = mkdtempSync(join(tmpdir(), 'native-headless-build-'))
  try {
    const xml = join(SOURCES, `${PROTOCOL}.xml`)
    const header = join(work, `${PROTOCOL}-client-protocol.h`)
    const code = join(work, `${PROTOCOL}-protocol.c`)
    run(['wayland-scanner', 'client-header', xml, header])
    run(['wayland-scanner', 'private-code', xml, code])
    const flags = run(['pkg-config', '--cflags', '--libs', 'wayland-client', 'xkbcommon'])
      .trim()
      .split(/\s+/)
    const built = join(work, 'keyboard')
    run([
      'cc',
      '-O1',
      '-Wall',
      '-I',
      work,
      '-o',
      built,
      join(SOURCES, 'keyboard.c'),
      code,
      ...flags
    ])
    mkdirSync(join(binary, '..'), { recursive: true })
    renameSync(built, binary)
    return binary
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export interface Keyboard {
  stop(): Promise<void>
}

/** Attaches a virtual keyboard to the seat of the compositor on `display`. */
export async function startKeyboard(
  base: NodeJS.ProcessEnv,
  display: string,
  runtimeDir: string
): Promise<Keyboard> {
  const client = Bun.spawn([buildKeyboard()], {
    env: { ...base, WAYLAND_DISPLAY: display, XDG_RUNTIME_DIR: runtimeDir },
    stdout: 'pipe',
    stderr: 'inherit'
  })
  const stop = async () => {
    client.kill()
    await client.exited
  }
  try {
    await awaitLine({
      process: client,
      stream: client.stdout,
      pattern: /^ready$/,
      timeoutMs: STARTUP_TIMEOUT_MS,
      label: 'the virtual keyboard'
    })
    return { stop }
  } catch (error) {
    await stop()
    throw error
  }
}
