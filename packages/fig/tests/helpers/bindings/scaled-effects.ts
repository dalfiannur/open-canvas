import type { NodeChange, VariableDataEntry } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import {
  floatVariableAlias,
  multipliedVariable
} from '@open-pencil/test-support/fig/variable-expressions'

import { COLLECTION, documentRecords, MODES, PAGE } from './locked-ratio'

const VARIABLE = 5
const INSTANCE_SCALE = 1.5

const alias = floatVariableAlias(VARIABLE)

/** The variable on its own, or times a constant as Figma writes a scaled binding. */
const timesVariable = (factor: number): VariableDataEntry =>
  factor === 1 ? alias : multipliedVariable(alias, factor)

const shadow = (factor: number, length: number) => ({
  type: 'DROP_SHADOW' as const,
  color: { r: 0, g: 0, b: 0, a: 0.5 },
  offset: { x: 0, y: length },
  radius: length,
  spread: 0,
  visible: true,
  blendMode: 'NORMAL' as const,
  radiusVar: timesVariable(factor),
  yVar: timesVariable(factor)
})

/**
 * A card whose shadow's radius and offset are `factor` times a variable, and an instance of it
 * placed at 1.5× in a frame in the variable's second mode, which either keeps the card's shadow or writes its own with the scale saved
 * into the constant.
 */
export function scaledCardWithVariableShadow(
  factor: number,
  instanceWritesEffects: boolean
): NodeChange[] {
  return [
    ...documentRecords({ [VARIABLE]: [4, 10] }),
    {
      guid: guid(30),
      type: 'SYMBOL',
      name: 'Card',
      parentIndex: { guid: PAGE, position: 'a' },
      size: { x: 100, y: 60 },
      effects: [shadow(factor, 4 * factor)]
    },
    {
      guid: guid(31),
      type: 'FRAME',
      name: 'Raised',
      parentIndex: { guid: PAGE, position: 'b' },
      size: { x: 300, y: 300 },
      variableModeBySetMap: {
        entries: [{ variableSetID: { guid: COLLECTION }, variableModeID: MODES[1] }]
      }
    },
    {
      guid: guid(40),
      type: 'INSTANCE',
      name: 'Scaled card',
      parentIndex: { guid: guid(31), position: 'a' },
      size: { x: 100 * INSTANCE_SCALE, y: 60 * INSTANCE_SCALE },
      symbolData: { symbolID: guid(30), uniformScaleFactor: INSTANCE_SCALE },
      ...(instanceWritesEffects && {
        effects: [shadow(factor * INSTANCE_SCALE, 4 * factor * INSTANCE_SCALE)]
      })
    }
  ] as NodeChange[]
}

const LEAF = 20
const WIDE_LEAF = 21
const CARD = 30
const NESTED = 31
const OUTER = 40
const SAVED_WIDTH = 41

/**
 * A card holding an instance of a leaf that binds its width and saves another, and an instance of
 * the card that swaps that nested instance for a wide leaf in the compact mode.
 */
export function swappedInstanceBindingItsWidth(): NodeChange[] {
  const leaf = (id: number, position: string, width: number): NodeChange => ({
    guid: guid(id),
    type: 'SYMBOL',
    parentIndex: { guid: PAGE, position },
    size: { x: width, y: 10 }
  })
  return [
    ...documentRecords({ [VARIABLE]: [40, 64] }),
    leaf(LEAF, 'a', 40),
    leaf(WIDE_LEAF, 'b', 64),
    leaf(CARD, 'c', 100),
    {
      guid: guid(NESTED),
      type: 'INSTANCE',
      parentIndex: { guid: guid(CARD), position: 'a' },
      size: { x: SAVED_WIDTH, y: 10 },
      symbolData: { symbolID: guid(LEAF) },
      variableConsumptionMap: {
        entries: [{ variableField: 'WIDTH', variableData: alias }]
      }
    },
    {
      guid: guid(OUTER),
      type: 'INSTANCE',
      parentIndex: { guid: PAGE, position: 'd' },
      size: { x: 100, y: 10 },
      symbolData: {
        symbolID: guid(CARD),
        symbolOverrides: [
          {
            guidPath: { guids: [guid(NESTED)] },
            overriddenSymbolID: guid(WIDE_LEAF),
            variableModeBySetMap: {
              entries: [{ variableSetID: { guid: COLLECTION }, variableModeID: MODES[0] }]
            }
          }
        ]
      }
    }
  ] as NodeChange[]
}
