import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { awaitLine } from './output'

/** sway names the socket it opens in its log, at the verbose level. */
const DISPLAY_LINE = /Running compositor on wayland display '([^']+)'/

const STARTUP_TIMEOUT_MS = 15_000

/** One output, as a monitor would give; the headless backend names it `HEADLESS-1`. */
export const COMPOSITOR_CONFIG = 'output HEADLESS-1 mode 1920x1080@60Hz position 0 0\n'

/** The Wayland display a line of sway's log says it runs on, if it is that line. */
export function parseDisplay(line: string): string | undefined {
  return DISPLAY_LINE.exec(line)?.[1]
}

/**
 * The environment sway runs in: the headless backend, which has no input devices to wait for, and
 * pixman, which needs no GPU. `WLR_RENDERER` stays what a caller set.
 */
export function compositorEnv(base: NodeJS.ProcessEnv, runtimeDir: string): NodeJS.ProcessEnv {
  return {
    ...base,
    XDG_RUNTIME_DIR: runtimeDir,
    WLR_BACKENDS: 'headless',
    WLR_LIBINPUT_NO_DEVICES: '1',
    WLR_RENDERER: base.WLR_RENDERER ?? 'pixman'
  }
}

export interface Compositor {
  /** The Wayland display clients connect to, relative to the runtime directory. */
  display: string
  /** sway's IPC socket, which `swaymsg` reads through `SWAYSOCK`. */
  swaySocket: string
  stop(): Promise<void>
}

/** Starts a sway that shows on no screen and resolves once it accepts clients. */
export async function startCompositor(
  base: NodeJS.ProcessEnv,
  runtimeDir: string
): Promise<Compositor> {
  const directory = mkdtempSync(join(tmpdir(), 'native-headless-sway-'))
  const config = join(directory, 'config')
  writeFileSync(config, COMPOSITOR_CONFIG)

  // `--unsupported-gpu`: sway refuses to start where an NVIDIA driver is loaded, as on a host a
  // container shares, though this one draws with pixman and never opens the GPU.
  const sway = Bun.spawn(['sway', '--verbose', '--unsupported-gpu', '--config', config], {
    env: compositorEnv(base, runtimeDir),
    stdout: 'ignore',
    stderr: 'pipe'
  })
  const stop = async () => {
    sway.kill()
    await sway.exited
    rmSync(directory, { recursive: true, force: true })
  }
  try {
    const found = await awaitLine({
      process: sway,
      stream: sway.stderr,
      pattern: DISPLAY_LINE,
      timeoutMs: STARTUP_TIMEOUT_MS,
      label: 'sway'
    })
    const display = found[1]
    if (!display) throw new Error('sway named no Wayland display')
    return {
      display,
      swaySocket: join(runtimeDir, `sway-ipc.${process.getuid?.() ?? 0}.${sway.pid}.sock`),
      stop
    }
  } catch (error) {
    await stop()
    throw error
  }
}
