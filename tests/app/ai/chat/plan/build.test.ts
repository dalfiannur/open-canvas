import { expect, test } from 'bun:test'

import { OpenCanvasAPI } from '@opencanvas/core/opencanvas-api'

import { stripModelNotes } from '@/app/ai/chat/context'
import { planBuildSubmission } from '@/app/ai/chat/plan/build'
import { makeFigmaFromStore } from '@/app/automation/bridge/figma-factory'
import { createEditorStore } from '@/app/editor/session/create'

test('building a plan sends the spec as it reads now, which the transcript leaves out', async () => {
  const store = createEditorStore()
  try {
    const spec = await new OpenCanvasAPI(makeFigmaFromStore(store)).createSpec(
      '# Plan\n\n1. Step\n'
    )
    const message = await planBuildSubmission(store, spec.id, (plan) => `Build ${plan}.`)
    expect(message?.displayText).toBe(
      `Build [${spec.name}](openpencil://node/${encodeURIComponent(spec.id)}).`
    )
    expect(message?.modelText).toContain('1. Step')
    expect(stripModelNotes(message?.modelText ?? '')).toBe(message?.displayText ?? '')
  } finally {
    store.dispose()
  }
})

test('building sends the plan as edited after the model wrote it', async () => {
  const store = createEditorStore()
  try {
    const opencanvas = new OpenCanvasAPI(makeFigmaFromStore(store))
    const spec = await opencanvas.createSpec('# Plan\n\n1. Old step\n')
    await opencanvas.setSpecMarkdown(spec.id, '# Plan\n\n1. New step\n')
    const message = await planBuildSubmission(store, spec.id, (plan) => plan)
    expect(message?.modelText).toContain('1. New step')
    expect(message?.modelText).not.toContain('Old step')
  } finally {
    store.dispose()
  }
})

test('a deleted spec has no plan to build', async () => {
  const store = createEditorStore()
  try {
    expect(await planBuildSubmission(store, '0:404', (plan) => plan)).toBeNull()
  } finally {
    store.dispose()
  }
})
