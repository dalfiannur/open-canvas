import { describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'

import * as v from 'valibot'

import { startHeadless } from '../src/headless'

const HAS_TOOLCHAIN = ['sway', 'swaymsg', 'cc', 'wayland-scanner', 'pkg-config'].every((tool) =>
  Bun.which(tool)
)

const seatsSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(v.object({ devices: v.array(v.object({ type: v.string() })) }))
)

// Needs sway and the keyboard client's build tools, which the CI job installs and most runners lack.
describe.skipIf(!HAS_TOOLCHAIN)('startHeadless', () => {
  test('gives the seat a keyboard, so a window can be the active one', async () => {
    const session = await startHeadless()
    try {
      const seats = Bun.spawnSync(['swaymsg', '--type', 'get_seats', '--raw'], { env: session.env })
      const [seat] = v.parse(seatsSchema, seats.stdout.toString())

      expect(seat?.devices.map((device) => device.type)).toContain('keyboard')
      expect(session.env.DISPLAY).toBeUndefined()
    } finally {
      await session.stop()
    }
  })

  test('removes the compositor when it stops', async () => {
    const session = await startHeadless()
    const socket = session.env.SWAYSOCK ?? ''
    expect(existsSync(socket)).toBe(true)

    await session.stop()

    expect(existsSync(socket)).toBe(false)
  })
})
