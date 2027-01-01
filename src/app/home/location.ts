import { StorageSerializers, useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'
import { computed, ref } from 'vue'

import { IS_BROWSER } from '@open-pencil/core/constants'

const homeLocationSchema = v.variant('kind', [
  v.object({ kind: v.literal('recent') }),
  v.object({ kind: v.literal('storage') })
])

export type HomeLocation = v.InferOutput<typeof homeLocationSchema>

const RECENT: HomeLocation = { kind: 'recent' }

const stored = !IS_BROWSER
  ? ref<unknown>(null)
  : useLocalStorage<unknown>('open-pencil:home-location', null, {
      serializer: StorageSerializers.object,
      writeDefaults: false
    })

/**
 * Where Home lists documents from; Recent until the person picks another place, and for one an
 * older version saved that Home no longer has.
 */
export const homeLocation = computed<HomeLocation>({
  get() {
    const parsed = v.safeParse(homeLocationSchema, stored.value)
    return parsed.success ? parsed.output : RECENT
  },
  set(location) {
    stored.value = location
  }
})
