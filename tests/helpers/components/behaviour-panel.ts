import { expectDefined } from '@open-pencil/test-support/assert'

import { openPopup, settleFully } from '#tests/helpers/components/interact'
import type { MountedComponent } from '#tests/helpers/components/mount'
import { button, comboboxNamed, optionMatching, section } from '#tests/helpers/components/query'

const MOUSE = { button: 0, ctrlKey: false, pointerType: 'mouse', bubbles: true, cancelable: true }

/** The Design panel's Behaviour section. */
export function behaviourSection(panel: MountedComponent): HTMLElement {
  return section(panel.root, 'Behaviour')
}

/** Chooses the option whose text matches `name` in the popup `trigger` opened. */
async function chooseMatching(
  panel: MountedComponent,
  trigger: HTMLElement,
  name: RegExp
): Promise<void> {
  await openPopup(panel, trigger)
  const option = optionMatching(document.body, name)
  for (const type of ['pointerdown', 'pointerup', 'click'])
    option.dispatchEvent(new PointerEvent(type, MOUSE))
  await settleFully(panel)
}

/** Gives the selected set or component the behaviour of the kind whose name matches `kind`. */
export async function addBehaviour(panel: MountedComponent, kind: RegExp): Promise<HTMLElement> {
  const section = behaviourSection(panel)
  await chooseMatching(panel, button(section, 'Add behaviour'), kind)
  return section
}

/** Binds a behaviour's value to the property `property` through the combobox named `name`. */
export async function bindValue(
  panel: MountedComponent,
  name: string,
  property: string
): Promise<void> {
  const trigger = comboboxNamed(behaviourSection(panel), name)
  await chooseMatching(panel, trigger, new RegExp(`^${property}$`))
}

/** The text of the combobox named `name` in the Behaviour section, or none when it has none. */
export function comboboxText(panel: MountedComponent, name: string): string | undefined {
  const found = [...behaviourSection(panel).querySelectorAll<HTMLElement>('[role=combobox]')].find(
    (element) => element.getAttribute('aria-label') === name
  )
  return found && expectDefined(found.textContent, name).trim()
}
