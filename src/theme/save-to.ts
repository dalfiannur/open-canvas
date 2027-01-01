/** The progress and place of a document being saved to the storage bucket. */
export default {
  slots: {
    place:
      'flex w-full items-center gap-3 rounded-lg border border-border bg-panel-field px-3 py-2 text-start',
    placeIcon: 'size-3.5 shrink-0 text-muted',
    placeLabel: 'min-w-0 flex-1 truncate text-xs text-surface',
    stack: 'flex flex-col gap-4',
    note: 'text-2xs leading-relaxed text-muted',
    progress: 'flex flex-col gap-1.5',
    progressTrack: 'h-1 overflow-hidden rounded-full bg-panel-field',
    progressBar: 'h-full rounded-full bg-accent transition-[width] motion-reduce:transition-none',
    progressText: 'text-2xs text-muted tabular-nums'
  }
} as const
