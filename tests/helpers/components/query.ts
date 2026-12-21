/** The Design panel's section named `name`: what Playwright's `getByRole('region', { name })` finds. */
export function section(root: ParentNode, name: string): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>('section[aria-label]')].find(
    (element) => element.getAttribute('aria-label') === name
  )
  if (!found) throw new Error(`No section named "${name}"`)
  return found
}

/** A button by its accessible name. */
export function button(root: ParentNode, name: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (element) => (element.getAttribute('aria-label') ?? element.textContent?.trim()) === name
  )
  if (!found) throw new Error(`No button named "${name}"`)
  return found
}

/** The list rows of a property, as `data-property` and `data-index` mark them. */
export function propertyItems(root: ParentNode, property: string): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>(`[data-property=${JSON.stringify(property)}][data-index]`)
  ]
}

/** The element marked `data-property`: a number field's root, at rest and while edited. */
export function propertyField(root: ParentNode, property: string): HTMLElement {
  const found = root.querySelector<HTMLElement>(`[data-property=${JSON.stringify(property)}]`)
  if (!found) throw new Error(`No property field "${property}"`)
  return found
}

/** The spinbutton named `name`, at rest (a field's root) or while edited (its input). */
export function spinbutton(root: ParentNode, name: string): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>('[role=spinbutton]')].find(
    (element) => element.getAttribute('aria-label') === name
  )
  if (!found) throw new Error(`No spinbutton named "${name}"`)
  return found
}

/** The popup entry named `name`, such as a `role=option` or `role=menuitem`, in the page's popups. */
export function popupEntry(role: string, name: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>(`[role=${role}]`)].find(
    (element) => element.textContent?.trim() === name
  )
  if (!found) throw new Error(`No ${role} named "${name}"`)
  return found
}

/** The select trigger of a panel region, by its accessible name. */
export function comboboxNamed(root: ParentNode, name: string): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>('[role=combobox]')].find(
    (element) => element.getAttribute('aria-label') === name
  )
  if (!found) throw new Error(`No combobox named "${name}"`)
  return found
}

/** An open popover or dialog by its accessible name; the document holds it, not the panel. */
export function dialogNamed(name: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role=dialog]')].find(
    (element) => element.getAttribute('aria-label') === name
  )
}

/** The options of a listbox, as their text reads. */
export function optionTexts(root: ParentNode): string[] {
  return [...root.querySelectorAll<HTMLElement>('[role=option]')].map(
    (element) => element.textContent?.trim() ?? ''
  )
}

/** An option whose text matches. */
export function optionMatching(root: ParentNode, name: RegExp): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>('[role=option]')].find((element) =>
    name.test(element.textContent ?? '')
  )
  if (!found) throw new Error(`No option matching ${String(name)}`)
  return found
}

/** A group by its accessible name, from its label or the element it names as its label. */
export function groupNamed(root: ParentNode, name: string): HTMLElement | undefined {
  return [...root.querySelectorAll<HTMLElement>('[role=group]')].find((element) => {
    const labelledBy = element.getAttribute('aria-labelledby')
    const label = labelledBy ? document.getElementById(labelledBy)?.textContent?.trim() : undefined
    return (element.getAttribute('aria-label') ?? label) === name
  })
}

/** The header of the layer named `name`: the one that holds its name as a heading. */
export function layerHeader(root: ParentNode, name: string): HTMLElement {
  const found = [...root.querySelectorAll<HTMLElement>('header')].find((element) =>
    [...element.querySelectorAll('[role=heading]')].some(
      (heading) => heading.textContent?.trim() === name
    )
  )
  if (!found) throw new Error(`No layer header for "${name}"`)
  return found
}
