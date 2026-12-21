import { expect, test } from 'bun:test'

import {
  appPreferences,
  DEFAULT_APP_PREFERENCES,
  parseAppPreferences
} from '@/app/settings/preferences/store'
import { animationsEnabled } from '@/app/shell/motion'
import { motionTransitions, resolveMotionTransition } from '@/theme/motion/transitions'

test('motion presets preserve enabled intent and remove duration, delays and springs when off', () => {
  for (const transition of [
    motionTransitions.quick,
    motionTransitions.layout,
    { type: 'spring' as const, stiffness: 800, damping: 50, delay: 2 }
  ]) {
    expect(resolveMotionTransition(true, transition)).toBe(transition)
    expect(resolveMotionTransition(false, transition)).toEqual({ duration: 0 })
  }
})

test('legacy or unusable animation preferences read as following the system', () => {
  for (const appearance of [undefined, null, { animations: 'invalid' }]) {
    appPreferences.value = parseAppPreferences({ version: 1, appearance })
    expect(appPreferences.value.appearance.animations).toBe('system')
    // With no reduced-motion preference from the system, animations run in full.
    expect(animationsEnabled.value).toBe(true)
  }
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
})
