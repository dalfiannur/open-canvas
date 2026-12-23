import { afterAll, beforeAll, expect, test } from 'bun:test'

import { until } from '#tests/helpers/components/app/shell'
import {
  openCodePanel,
  replaceCode,
  useCodePanels,
  warningTexts
} from '#tests/helpers/components/code/panel'
import { installDom, uninstallDom } from '#tests/helpers/components/mount'

beforeAll(installDom)
afterAll(uninstallDom)
const panels = useCodePanels()

test("the Design JSX editor flags props an element does not take, and accepts each element's own", async () => {
  const view = await openCodePanel(await panels.mount())
  replaceCode(
    view,
    [
      '<Frame w={400} h={300}>',
      '  <Shape name="a" kind="diamond" textSize="large" typeface="bookish">A</Shape>',
      '  <Sticky color="yellow" author="Ada">Hi</Sticky>',
      '  <Connector from="a" to="a" line="curved" startCap="none" />',
      '  <Frame from="x" bogus={1} />',
      '</Frame>'
    ].join('\n')
  )
  await until(() => warningTexts().length > 0)
  expect(warningTexts()).toEqual(['from', 'bogus'])
})
