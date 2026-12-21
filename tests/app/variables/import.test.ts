import { expect, test } from 'bun:test'

import { createEditorStore } from '@/app/editor/session/create'
import { importTokenFiles } from '@/app/editor/tokens/dialog'

import { pressMouse, wait } from '#tests/helpers/components/interact'
import {
  allById,
  byId,
  clickRow,
  modUndo,
  need,
  settleSwap,
  useVariablesDialog,
  variableRows
} from '#tests/helpers/components/variables'

const open = useVariablesDialog()

const theme = (background: string) =>
  JSON.stringify({
    color: {
      $type: 'color',
      background: { $value: background },
      surface: { $value: '{color.background}' }
    },
    space: { md: { $type: 'dimension', $value: { value: 1, unit: 'rem' } } }
  })

/** A picked file, with the folder path a folder pick records on it. */
function pickedFile(name: string, content: unknown, relativePath = ''): File {
  const file = new File([JSON.stringify(content)], name, { type: 'application/json' })
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath })
  return file
}

/** A CLI `tokens --format dtcg` export: a resolver at the root, one file per mode below it. */
function dtcgExport(): File[] {
  const resolver = {
    version: '2025-11-01',
    sets: {
      Primitive: { sources: [{ $ref: 'Primitive/Mode 1.tokens.json' }] },
      Layout: { sources: [{ $ref: 'Layout/Mode 1.tokens.json' }] }
    },
    modifiers: {
      Theme: {
        contexts: {
          Light: [{ $ref: 'Theme/Light.tokens.json' }],
          Dark: [{ $ref: 'Theme/Dark.tokens.json' }]
        },
        default: 'Light'
      }
    },
    resolutionOrder: [
      { $ref: '#/sets/Primitive' },
      { $ref: '#/sets/Layout' },
      { $ref: '#/modifiers/Theme' }
    ]
  }
  const mode = (collection: string, name: string, isDefault = true) => ({
    $extensions: { 'dev.openpencil': { collection, mode: name, default: isDefault } }
  })
  const file = (path: string, content: unknown) =>
    pickedFile(path.split('/').pop() ?? path, content, `tokens-output/${path}`)
  return [
    file('tokens.resolver.json', resolver),
    file('Primitive/Mode 1.tokens.json', {
      color: { $type: 'color', brand: { $value: '#2563eb' } },
      ...mode('Primitive', 'Mode 1')
    }),
    file('Layout/Mode 1.tokens.json', {
      space: { $type: 'dimension', md: { $value: { value: 8, unit: 'px' } } },
      ...mode('Layout', 'Mode 1')
    }),
    file('Theme/Light.tokens.json', {
      color: { $type: 'color', surface: { $value: '#ffffff' } },
      ...mode('Theme', 'Light')
    }),
    file('Theme/Dark.tokens.json', {
      color: { $type: 'color', surface: { $value: '#09090b' } },
      ...mode('Theme', 'Dark', false)
    })
  ]
}

/** Reads the picked files into the dialog's import preview, as its Import buttons do after a pick. */
async function pickFiles(panel: Awaited<ReturnType<typeof open>>, files: File[]) {
  importTokenFiles(panel.store, files)
  for (let attempt = 0; attempt < 50 && !byId('variables-import-confirm'); attempt++) {
    await wait(20)
  }
  await settleSwap(panel)
}

async function confirmImport(panel: Awaited<ReturnType<typeof open>>) {
  expect(need('variables-import-summary').textContent?.trim()).toBe(
    '3 to add · 0 to update · 0 skipped'
  )
  pressMouse(need('variables-import-confirm'))
  await settleSwap(panel)
  await wait(50)
  expect(byId('variables-import-dialog')).toBeNull()
}

test('design token files import as a collection with a mode per file', async () => {
  const panel = await open(createEditorStore())
  await pickFiles(panel, [
    new File([theme('#ffffff')], 'Light.tokens.json', { type: 'application/json' }),
    new File([theme('#09090b')], 'Dark.tokens.json', { type: 'application/json' })
  ])
  await confirmImport(panel)

  expect(variableRows()).toHaveLength(3)
  const stylesheet = need('token-output').textContent ?? ''
  expect(stylesheet).toContain('--spacing-md: 1rem')
  // Each file is a mode: the second one's value goes under its condition.
  expect(stylesheet).toMatch(/="dark"\][^}]*--color-background: #09090b/i)

  // The whole import is one step on the document's history.
  await clickRow(panel, variableRows()[0] ?? document.body)
  modUndo(variableRows()[0] ?? document.body)
  await settleSwap(panel)
  expect(variableRows()).toHaveLength(0)
})

test('a dtcg export folder imports through its resolver', async () => {
  const panel = await open(createEditorStore())
  await pickFiles(panel, dtcgExport())
  await confirmImport(panel)

  // The resolver's refs all resolved: one collection per set and modifier, each holding
  // the tokens of the files it refers to. One collection's variables show at a time.
  const collections = () =>
    allById('variables-collection-tab').map((tab) => tab.textContent?.trim())
  expect(collections().map((name) => name?.replace(/\d+$/, '').trim())).toEqual([
    'Primitive',
    'Layout',
    'Theme'
  ])
  const stylesheet = () => need('token-output').textContent ?? ''
  const showCollection = async (index: number) => {
    pressMouse(allById('variables-collection-tab')[index] ?? document.body)
    await settleSwap(panel)
  }
  expect(variableRows()).toHaveLength(1)
  expect(stylesheet()).toMatch(/--color-brand: #2563eb/i)

  await showCollection(1)
  expect(variableRows()).toHaveLength(1)
  expect(stylesheet()).toContain('--spacing-md: 8px')

  await showCollection(2)
  expect(variableRows()).toHaveLength(1)
  // Theme's second mode holds the dark value.
  expect(stylesheet()).toMatch(/="dark"\][^}]*--color-surface: #09090b/i)
})
