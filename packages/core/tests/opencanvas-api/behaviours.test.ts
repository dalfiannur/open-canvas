import { describe, expect, test } from 'bun:test'

import { FigmaAPI } from '@opencanvas/core/figma-api'
import { compileScript } from '@opencanvas/core/tools'
import { SceneGraph } from '@opencanvas/scene-graph'
import { readBehaviour, readListingPart } from '@opencanvas/scene-graph/behaviours'

/** Run a script against a fresh document with a two-variant Switch set and a thumb frame. */
async function run(code: string) {
  const graph = new SceneGraph()
  const figma = new FigmaAPI(graph)
  await compileScript(`
    const off = figma.createComponent()
    off.name = 'State=Off'
    const on = figma.createComponent()
    on.name = 'State=On'
    const set = figma.combineAsVariants([off, on], figma.currentPage)
    set.name = 'Switch'
    const thumb = figma.createFrame()
    thumb.name = 'Thumb'
    off.appendChild(thumb)
  `)(figma)
  const set = [...graph.getAllNodes()].find((node) => node.name === 'Switch')
  if (!set) throw new Error('No switch set')
  const result = await compileScript(code)(figma)
  return { graph, set, result }
}

describe('opencanvas scripting API', () => {
  test('a script sets a transition by values or variable names, and clears it', async () => {
    const { set, result } = await run(`
      const motion = figma.variables.createVariableCollection('Motion')
      figma.variables.createVariable('Easing/Standard', motion, 'EASING')
      const set = figma.currentPage.findOne((node) => node.name === 'Switch')
      const behaviour = opencanvas.setBehaviour(set, 'switch')
      behaviour.transition = { duration: 0.2, easing: { variable: 'Easing/Standard' } }
      const read = behaviour.transition
      return { read }
    `)
    expect(result).toEqual({
      read: { duration: 0.2, easing: { variable: 'Easing/Standard' } }
    })
    expect(readBehaviour(set)?.transition?.duration).toBe(0.2)
  })

  test('a script gives a component set a behaviour by property and slot names', async () => {
    const { graph, set, result } = await run(`
      const set = figma.currentPage.findOne((node) => node.name === 'Switch')
      const thumb = set.findOne((node) => node.name === 'Thumb')
      const behaviour = opencanvas.setBehaviour(set, 'switch')
      behaviour.bindValue('value', 'State').bindPart('thumb', thumb)
      return { spec: behaviour.spec, missing: behaviour.missing }
    `)
    expect(result).toEqual({
      spec: {
        kind: 'switch',
        values: { value: { property: 'State', on: 'On', off: 'Off' } },
        parts: { thumb: 'Thumb' }
      },
      missing: []
    })
    expect(readBehaviour(graph.getNode(set.id) ?? set)?.kind).toBe('switch')
  })

  test('a dialog recommends a title it does not require', async () => {
    const { result } = await run(`
      const set = figma.currentPage.findOne((node) => node.name === 'Switch')
      const title = figma.createFrame()
      set.children[0].appendChild(title)
      const dialog = opencanvas.setBehaviour(set, 'dialog')
      const untitled = dialog.toJSON()
      dialog.bindPart('title', title)
      return { untitled, titled: dialog.recommended }
    `)
    expect(result).toMatchObject({
      untitled: { missing: ['trigger', 'content'], recommended: ['title'] },
      titled: []
    })
  })

  test('a variant reads its set’s behaviour, and removing it leaves the component alone', async () => {
    const { graph, set, result } = await run(`
      const set = figma.currentPage.findOne((node) => node.name === 'Switch')
      opencanvas.setBehaviour(set, { kind: 'switch', values: { value: 'State' } })
      const variant = set.children[0]
      const kind = opencanvas.getBehaviour(variant).kind
      opencanvas.getBehaviour(set).remove()
      return [kind, opencanvas.getBehaviour(set), opencanvas.behaviourKinds.length]
    `)
    expect(result).toEqual(['switch', null, 22])
    expect(graph.getNode(set.id)?.componentPropertyDefinitions.map((item) => item.name)).toContain(
      'State'
    )
  })

  test('names the component lacks fail with what it has', async () => {
    await expect(
      run(`
        const set = figma.currentPage.findOne((node) => node.name === 'Switch')
        opencanvas.setBehaviour(set, { kind: 'switch', values: { value: 'Checked' } })
      `)
    ).rejects.toThrow('named "Checked"; the component has "State"')
  })
})

describe('listing roles', () => {
  /** A menu component whose Content frame, made its content slot, lists a heading and an item. */
  const MENU = `
    const menu = figma.createComponent()
    menu.name = 'Menu'
    const trigger = figma.createFrame()
    trigger.name = 'Trigger'
    const content = figma.createFrame()
    content.name = 'Content'
    menu.appendChild(trigger)
    menu.appendChild(content)
    const heading = figma.createText()
    heading.name = 'Heading'
    content.appendChild(heading)
    const item = figma.createFrame()
    item.name = 'Item'
    content.appendChild(item)
    opencanvas.setBehaviour(menu, 'dropdownMenu').bindPart('trigger', trigger).bindPart('content', content)
  `

  test('a script reads and sets what a layer is in a menu’s listing', async () => {
    const { graph, result } = await run(`
      ${MENU}
      const before = opencanvas.getListingRole(heading)
      opencanvas.setListingRole(heading, 'label')
      const after = opencanvas.getListingRole(heading)
      opencanvas.setListingRole(item, 'item')
      return { before, after, item: opencanvas.getListingRole(item) }
    `)
    expect(result).toEqual({ before: 'item', after: 'label', item: 'item' })
    const heading = [...graph.getAllNodes()].find((node) => node.name === 'Heading')
    expect(heading && readListingPart(heading)).toBe('label')
  })

  test('a menu’s behaviour lists its entries with their roles, a group’s inside it', async () => {
    const { result } = await run(`
      ${MENU}
      const group = figma.createFrame()
      group.name = 'Account'
      content.insertChild(1, group)
      const title = figma.createText()
      title.name = 'Title'
      group.appendChild(title)
      const profile = figma.createFrame()
      profile.name = 'Profile'
      group.appendChild(profile)
      opencanvas.setListingRole(heading, 'label')
      opencanvas.setListingRole(group, 'group')
      opencanvas.setListingRole(title, 'label')
      const behaviour = opencanvas.getBehaviour(menu)
      const unbound = opencanvas.setBehaviour(figma.createComponent(), 'dropdownMenu')
      return {
        listing: behaviour.toJSON().listing,
        ids: { heading: heading.id, group: group.id, title: title.id, profile: profile.id, item: item.id },
        unbound: unbound.listing
      }
    `)
    const { listing, ids, unbound } = result as {
      listing: unknown
      ids: Record<string, string>
      unbound: unknown
    }
    expect(listing).toEqual({
      part: 'content',
      entries: [
        { id: ids.heading, name: 'Heading', role: 'label' },
        {
          id: ids.group,
          name: 'Account',
          role: 'group',
          labelledBy: ids.title,
          entries: [
            { id: ids.title, name: 'Title', role: 'label' },
            { id: ids.profile, name: 'Profile', role: 'item' }
          ]
        },
        { id: ids.item, name: 'Item', role: 'item' }
      ]
    })
    expect(unbound).toBeNull()
  })

  test('a set’s listing names the layers of the variant asked about, or of one that has it', async () => {
    const { result } = await run(`
      const set = figma.currentPage.findOne((node) => node.name === 'Switch')
      const [off, on] = set.children
      const content = figma.createFrame()
      content.name = 'Content'
      off.appendChild(content)
      const item = figma.createFrame()
      item.name = 'Item'
      content.appendChild(item)
      opencanvas.setBehaviour(set, 'dropdownMenu').bindPart('content', content)
      return {
        ids: { off: off.id, on: on.id, item: item.id },
        set: opencanvas.getBehaviour(set).listing,
        on: opencanvas.getBehaviour(on).listing
      }
    `)
    const { ids, ...listings } = result as { ids: Record<string, string> }
    expect(listings).toEqual({
      set: {
        part: 'content',
        variant: ids.off,
        entries: [{ id: ids.item, name: 'Item', role: 'item' }]
      },
      // The On variant has no content slot of its own, so the Off variant's is listed.
      on: {
        part: 'content',
        variant: ids.off,
        entries: [{ id: ids.item, name: 'Item', role: 'item' }]
      }
    })
  })

  test('the handle setBehaviour returns for a variant lists that variant’s layers', async () => {
    const { graph, result } = await run(`
      const set = figma.currentPage.findOne((node) => node.name === 'Switch')
      const [off, on] = set.children
      const content = figma.createFrame()
      content.name = 'Content'
      off.appendChild(content)
      const onContent = figma.createFrame()
      onContent.name = 'Content'
      on.appendChild(onContent)
      opencanvas.setBehaviour(set, 'dropdownMenu').bindPart('content', content)
      return { on: on.id, content: content.id, onContent: onContent.id }
    `)
    const ids = result as { on: string; content: string; onContent: string }
    // The On variant's Content serves the same slot, so each variant has a listing of its own.
    graph.updateNode(ids.onContent, {
      componentPropertyReferences: graph.getNode(ids.content)?.componentPropertyReferences
    })
    const listed = await compileScript(`
      const on = figma.getNodeById('${ids.on}')
      const spec = opencanvas.getBehaviour(on).toJSON()
      return opencanvas.setBehaviour(on, spec).listing?.variant
    `)(new FigmaAPI(graph))
    expect(listed).toBe(ids.on)
  })

  test('a layer outside a listing, or an unknown role, fails with why', async () => {
    const { result } = await run(`
      ${MENU}
      const errors = []
      for (const attempt of [
        () => opencanvas.setListingRole(trigger, 'label'),
        () => opencanvas.setListingRole(heading, 'heading')
      ])
        try {
          attempt()
        } catch (error) {
          errors.push(error.message)
        }
      return errors
    `)
    expect(result).toEqual([
      expect.stringContaining('Trigger is not in a listing'),
      expect.stringContaining('Unknown listing role heading')
    ])
  })
})
