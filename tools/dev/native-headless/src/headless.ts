import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { startCompositor } from './compositor'
import { startKeyboard } from './keyboard'

export interface HeadlessSession {
  /** The environment for a program that should show its windows only here. */
  env: NodeJS.ProcessEnv
  stop(): Promise<void>
}

/**
 * The environment of a program run in the session: the private display, and neither `DISPLAY` nor
 * `WAYLAND_SOCKET`, which could lead a GTK app to a screen someone is looking at.
 */
export function sessionEnv(
  base: NodeJS.ProcessEnv,
  session: { display: string; runtimeDir: string; swaySocket: string }
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...base,
    WAYLAND_DISPLAY: session.display,
    XDG_RUNTIME_DIR: session.runtimeDir,
    SWAYSOCK: session.swaySocket
  }
  delete env.DISPLAY
  delete env.WAYLAND_SOCKET
  return env
}

/**
 * Starts a compositor that shows on no screen, with a keyboard on its seat so the focused window is
 * the active one. Without a runtime directory in the environment, a private one holds its socket.
 */
export async function startHeadless(
  base: NodeJS.ProcessEnv = process.env
): Promise<HeadlessSession> {
  const given = base.XDG_RUNTIME_DIR
  const owned =
    given && existsSync(given) ? undefined : mkdtempSync(join(tmpdir(), 'native-headless-run-'))
  const runtimeDir = owned ?? given ?? ''

  const compositor = await startCompositor(base, runtimeDir).catch((error: unknown) => {
    if (owned) rmSync(owned, { recursive: true, force: true })
    throw error
  })
  try {
    const keyboard = await startKeyboard(base, compositor.display, runtimeDir)
    return {
      env: sessionEnv(base, {
        display: compositor.display,
        runtimeDir,
        swaySocket: compositor.swaySocket
      }),
      stop: async () => {
        await keyboard.stop()
        await compositor.stop()
        if (owned) rmSync(owned, { recursive: true, force: true })
      }
    }
  } catch (error) {
    await compositor.stop()
    if (owned) rmSync(owned, { recursive: true, force: true })
    throw error
  }
}
