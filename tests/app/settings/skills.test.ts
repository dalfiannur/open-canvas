import 'fake-indexeddb/auto'
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'

import { strToU8, zipSync } from 'fflate'

import { expectDefined } from '@open-pencil/test-support/assert'

import { removeUploadedSkill, uploadSkill } from '@/app/ai/skills/library'
import { skillPreferences } from '@/app/ai/skills/preferences'

import { pressMouse, settleFully, wait } from '#tests/helpers/components/interact'
import { installDom, uninstallDom, type MountedComponent } from '#tests/helpers/components/mount'
import { button } from '#tests/helpers/components/query'
import {
  controlNamed,
  installStorage,
  openSettings,
  resetSettingsState,
  testId,
  uninstallStorage
} from '#tests/helpers/components/settings-dialog'

const SKILL =
  '---\nname: grid\ndescription: Lay out pages on an eight-point grid.\n---\n# Grid\n\nSnap every frame to multiples of 8.'

beforeAll(async () => {
  await installDom()
  installStorage()
})
afterAll(async () => {
  uninstallStorage()
  await uninstallDom()
})

let mounted: MountedComponent | undefined
afterEach(async () => {
  mounted?.unmount()
  mounted = undefined
  // Reka's focus and presence callbacks run on timers; let them end while the page still exists.
  await wait(30)
  await removeUploadedSkill('grid')
  skillPreferences.value = { sources: {}, skills: {}, trustedFolders: {}, pickedSources: {} }
  resetSettingsState()
})

/** Opens the Skills page once its list has been read. */
async function openSkills(): Promise<MountedComponent> {
  const panel = (mounted = await openSettings('skills'))
  await wait(50)
  await settleFully(panel)
  return panel
}

const item = (name: string) => document.querySelector<HTMLElement>(`[data-item="${name}"]`)

test('an uploaded skill is switched in the list, read in its details, and deleted', async () => {
  // The file chooser is the browser's; what it hands over is read as an upload is.
  const archive = zipSync({ 'grid/SKILL.md': strToU8(SKILL) })
  expect(
    (await uploadSkill(new File([archive], 'grid.zip', { type: 'application/octet-stream' }))).ok
  ).toBe(true)

  let panel = await openSkills()
  const panelElement = testId('settings-skills-panel')
  let toggle = controlNamed('switch', 'grid', panelElement)
  expect(toggle.getAttribute('data-state')).toBe('checked')
  pressMouse(toggle)
  await settleFully(panel)
  expect(toggle.getAttribute('data-state')).toBe('unchecked')

  // Opened again, the switch is still off.
  panel.unmount()
  panel = await openSkills()
  toggle = controlNamed('switch', 'grid', testId('settings-skills-panel'))
  expect(toggle.getAttribute('data-state')).toBe('unchecked')

  const row = expectDefined(item('grid'))
  // The row's own button, not the switch, which is a button too.
  expectDefined(row.querySelector<HTMLButtonElement>('button:not([role=switch])')).click()
  await settleFully(panel)
  await wait(100)
  await settleFully(panel)
  const details = testId('settings-skill-details')
  const heading = [...details.querySelectorAll<HTMLElement>('h1, h2, h3, [role=heading]')].find(
    (element) => element.textContent?.trim() === 'Grid'
  )
  expect(heading).toBeDefined()
  expect(testId('settings-breadcrumb').textContent).toContain('grid')
  expect(expectDefined(details.querySelector('[role=switch]')).getAttribute('data-state')).toBe(
    'unchecked'
  )

  button(details, 'Delete skill').click()
  await settleFully(panel)
  const confirm = expectDefined(document.querySelector('[role=alertdialog]'))
  button(confirm, 'Delete skill').click()
  await settleFully(panel)
  await wait(300)
  await settleFully(panel)
  expect(document.querySelector('[data-test-id="settings-skill-details"]') === null).toBe(true)
  expect(item('grid') === null).toBe(true)
})
