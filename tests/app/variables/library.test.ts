import { expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'
import DesignPanel from '@/components/DesignPanel.vue'

import { openPopup, pressKey, pressMouse, settleFully } from '#tests/helpers/components/interact'
import { mountInStore } from '#tests/helpers/components/mount'
import { button, section } from '#tests/helpers/components/query'
import {
  allById,
  byId,
  clickRow,
  fieldNamed,
  need,
  seedLibraryCopies,
  useVariablesDialog,
  variableRow
} from '#tests/helpers/components/variables'

const open = useVariablesDialog()

test('library copies are told apart from local variables in the page panel and the inspector', async () => {
  const store = createEditorStore()
  seedLibraryCopies(store)
  const dialog = await open(store)
  const design = await mountInStore(DesignPanel, {}, store)
  try {
    await openPopup(design, button(section(design.root, 'Page'), 'Apply variable mode'))
    const collections = [...document.querySelectorAll('[role=menuitem]')].map((item) =>
      item.textContent?.trim()
    )
    expect(collections).toEqual(['Theme'])
    pressKey(document.querySelector('[role=menu]') ?? document.body, 'Escape')
    await settleFully(design)

    expect(section(design.root, 'Variables').textContent).toContain('2 / 1')

    const tabs = () => allById('variables-collection-tab')
    const tab = (text: string) => {
      const found = tabs().filter((entry) => entry.textContent?.includes(text))
      expect(found).toHaveLength(1)
      return found[0] ?? document.body
    }
    tab('Theme (1)')
    tab('Theme (2)')
    pressMouse(tab('Size'))
    await dialog.settle()
    await clickRow(dialog, variableRow('gap'))
    expect(byId('variables-hidden-from-publishing')).not.toBeNull()

    pressMouse(tab('Theme (1)'))
    await dialog.settle()
    await clickRow(dialog, variableRow('radius'))
    expect(fieldNamed(need('token-inspector'), 'Name').value).toBe('radius')
    expect(byId('variables-hidden-from-publishing')).toBeNull()
  } finally {
    design.unmount()
  }
})
