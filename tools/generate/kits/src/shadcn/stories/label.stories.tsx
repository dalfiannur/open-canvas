/** @jsxImportSource react */
import { ui } from './support'

const Label = ui('label', 'Label')

export default { title: 'shadcn/Label' }

/** A label, as one variant. */
export const Default = {
  parameters: { opencanvas: {} },
  render: () => <Label>Email</Label>
}
