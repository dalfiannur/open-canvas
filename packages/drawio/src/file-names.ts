/** Whether a file name is draw.io's for an editable export, such as `flow.drawio.png`. */
export function isDrawIOExportFileName(fileName: string): boolean {
  const name = fileName.toLowerCase()
  return name.endsWith('.drawio.png') || name.endsWith('.drawio.svg')
}
