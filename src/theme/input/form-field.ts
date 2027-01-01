/** A labelled form control with its error or hint underneath. */
export default {
  slots: {
    root: 'flex flex-col gap-1.5',
    labelRow: 'flex items-center justify-between',
    label: 'text-2xs font-medium text-muted data-[hidden=true]:sr-only',
    hint: 'text-2xs text-muted',
    error: 'text-2xs text-error'
  }
}
