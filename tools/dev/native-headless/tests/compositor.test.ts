import { describe, expect, test } from 'bun:test'

import { COMPOSITOR_CONFIG, compositorEnv, parseDisplay } from '../src/compositor'
import { sessionEnv } from '../src/headless'

describe('parseDisplay', () => {
  test('reads the display from the line sway logs when it starts', () => {
    expect(
      parseDisplay(
        "00:00:00.029 [INFO] [sway/server.c:799] Running compositor on wayland display 'wayland-3'"
      )
    ).toBe('wayland-3')
  })

  test('ignores other lines of the log', () => {
    expect(parseDisplay('00:00:00.002 [INFO] [wlr] Creating pixman renderer')).toBeUndefined()
  })
})

describe('compositorEnv', () => {
  test('runs sway headless, on the CPU unless a renderer was chosen', () => {
    const env = compositorEnv({ WLR_BACKENDS: 'wayland', PATH: '/bin' }, '/run/user/1')

    expect(env).toMatchObject({
      WLR_BACKENDS: 'headless',
      WLR_LIBINPUT_NO_DEVICES: '1',
      WLR_RENDERER: 'pixman',
      XDG_RUNTIME_DIR: '/run/user/1',
      PATH: '/bin'
    })
    expect(compositorEnv({ WLR_RENDERER: 'gles2' }, '/run/user/1').WLR_RENDERER).toBe('gles2')
  })

  test('has an output for windows to open on', () => {
    expect(COMPOSITOR_CONFIG).toContain('output HEADLESS-1')
  })
})

describe('sessionEnv', () => {
  test('points a program at the private display and away from a screen anyone watches', () => {
    const env = sessionEnv(
      { DISPLAY: ':0', WAYLAND_DISPLAY: 'wayland-0', WAYLAND_SOCKET: '7', HOME: '/home/a' },
      { display: 'wayland-1', runtimeDir: '/run/user/1', swaySocket: '/run/user/1/sway.sock' }
    )

    expect(env).toEqual({
      HOME: '/home/a',
      WAYLAND_DISPLAY: 'wayland-1',
      XDG_RUNTIME_DIR: '/run/user/1',
      SWAYSOCK: '/run/user/1/sway.sock'
    })
  })
})
