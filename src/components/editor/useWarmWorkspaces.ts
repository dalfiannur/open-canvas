import { computed, defineComponent, h, shallowRef, watch, type Component, type PropType } from 'vue'

import { memoryPressure } from '@/app/shell/memory/pressure'
import { allTabs, type Tab } from '@/app/tabs'
import { warmTabs } from '@/app/tabs/warm/preference'

import EditorWorkspace from './EditorWorkspace.vue'

/**
 * The document tabs whose editor `KeepAlive` keeps: the one in front, by the ID `shown` returns,
 * and as many shown before it as `warmTabs` asks, Home or a New file tab in front included. Each
 * workspace is a component named after its tab, so one leaves the cache as soon as its tab closes.
 */
export function useWarmWorkspaces(shown: () => string | null) {
  const warm = shallowRef<readonly string[]>([])
  const components = new Map<string, Component>()

  /**
   * Keeps the editors shown last: the one in front, if a document is, and `warmTabs` more, or none
   * more while the system is short of memory.
   */
  function trim(entries: readonly string[]): readonly string[] {
    const others = memoryPressure.value === 'normal' ? warmTabs.value : 0
    const kept = others + (shown() ? 1 : 0)
    return entries.length > kept ? entries.slice(entries.length - kept) : entries
  }

  watch(
    shown,
    (current) => {
      const others = warm.value.filter((tabId) => tabId !== current)
      warm.value = trim(current ? [...others, current] : others)
    },
    { immediate: true }
  )

  // Fewer tabs asked for in Settings, or memory running short, unmount the editors left longest
  // ago at once; more come back as their tabs are shown again.
  watch([warmTabs, memoryPressure], () => {
    const kept = trim(warm.value)
    if (kept !== warm.value) warm.value = kept
  })

  // A closed tab's editor goes with it.
  watch(
    () => allTabs.value.map((tab) => tab.id),
    (open) => {
      const kept = warm.value.filter((tabId) => open.includes(tabId))
      if (kept.length !== warm.value.length) warm.value = kept
    }
  )

  // Components of tabs no longer warm are made again if their tab comes back.
  watch(warm, (entries) => {
    for (const tabId of components.keys()) if (!entries.includes(tabId)) components.delete(tabId)
  })

  function nameOf(tabId: string): string {
    return `EditorWorkspace:${tabId}`
  }

  /** The workspace component for the tab, the same one each time while it stays warm. */
  function workspaceFor(tabId: string): Component {
    const existing = components.get(tabId)
    if (existing) return existing
    const created = defineComponent({
      name: nameOf(tabId),
      props: { tab: { type: Object as PropType<Tab>, required: true } },
      setup: (props) => () => h(EditorWorkspace, { tab: props.tab })
    })
    components.set(tabId, created)
    return created
  }

  return {
    workspaceFor,
    /** The names `KeepAlive` keeps; a name leaving the list unmounts its editor. */
    include: computed(() => warm.value.map(nameOf))
  }
}
