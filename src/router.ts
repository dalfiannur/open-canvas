import { once } from 'es-toolkit'
import { createRouter, createWebHistory } from 'vue-router'

import { homeLocation } from '@/app/home/location'

/**
 * The editor and its workspace load with the first address. Every address shares one workspace
 * component, which moving between them keeps.
 *
 * Both come from one import: the editor waits on WebAssembly at its top level, and WebKit before
 * Safari 27 (and WebKitGTK) resolves a second import of such a module before it finishes, so the
 * second route's component is not there yet (https://bugs.webkit.org/show_bug.cgi?id=242740).
 */
const editorViews = once(() => import('./views/editor'))
const EditorLayout = () => editorViews().then((views) => views.EditorLayout)
const WorkspaceView = () => editorViews().then((views) => views.WorkspaceView)

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      component: EditorLayout,
      children: [
        { path: '', component: WorkspaceView },
        {
          // Links to the storage workspace open Home on it.
          path: 'storage',
          redirect: (to) => {
            homeLocation.value = { kind: 'storage' }
            return { path: '/', query: to.query }
          }
        },
        { path: 'demo', component: WorkspaceView, meta: { demo: true } },
        // A peer-to-peer room, joined by its ID.
        { path: 'rooms/:roomId', component: WorkspaceView }
      ]
    }
  ]
})

export default router
