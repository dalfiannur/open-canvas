import { defineComponent, h, vShow, withDirectives } from 'vue'

import { createDocumentTab, activeTab } from '@/app/tabs'
import HomeWorkspace from '@/components/home/HomeWorkspace.vue'
import TabBar from '@/components/tabs/TabBar.vue'

/**
 * The window's tab bar over Home, laid out as `WorkspaceView` does: Home shows while the tab in
 * front holds no document, and a design picked there opens in a tab of its own.
 */
export const HomeWindow = defineComponent({
  setup() {
    return () =>
      h('div', [
        h(TabBar),
        withDirectives(h(HomeWorkspace, { onNewDocument: createDocumentTab }), [
          [vShow, Boolean(activeTab.value && activeTab.value.kind !== 'document')]
        ])
      ])
  }
})

/** Whether `v-show` hides the element, as Home is while a document is in front. */
export function isHidden(element: HTMLElement): boolean {
  return element.style.display === 'none'
}
