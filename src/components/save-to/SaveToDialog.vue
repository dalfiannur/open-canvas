<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import { formatStorageBytes } from '@/app/storage/format-bytes'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDialogCancel from '@/components/ui/dialog/AppDialogCancel.vue'
import AppFormDialog from '@/components/ui/dialog/AppFormDialog.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppFormField from '@/components/ui/input/AppFormField.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import saveToTheme from '@/theme/save-to'

import type { SaveToState } from './types'

const saveTo = tv(saveToTheme)

/**
 * Saving a document from this device to the storage bucket, while it takes long enough to notice
 * or once it failed. The saved copy opens in the same tab and syncs from then on; the file on
 * this device is left as it was.
 */
const { destination, state } = defineProps<{
  /** The bucket's name. */
  destination: string
  state: SaveToState
}>()

const open = defineModel<boolean>('open', { default: false })
const name = defineModel<string>('name', { default: '' })
const emit = defineEmits<{ save: [] }>()

const ui = saveTo()
const t = useMessages('save-to')
const saving = computed(() => state.kind === 'saving')
const progress = computed(() =>
  state.kind === 'saving' && state.totalBytes > 0
    ? Math.round((state.sentBytes / state.totalBytes) * 100)
    : 0
)
const errors = computed(() => ({
  offline: { heading: t.value.offlineHeading, description: t.value.offlineDescription },
  unavailable: { heading: t.value.failedHeading, description: t.value.failedDescription }
}))
</script>

<template>
  <AppFormDialog
    v-model:open="open"
    :heading="t.heading"
    :description="t.description"
    @submit="emit('save')"
  >
    <fieldset :class="ui.stack()" :disabled="saving">
      <AppFormField :label="t.name">
        <template #default="{ id }">
          <AppInput :id="id" v-model="name" />
        </template>
      </AppFormField>

      <AppFormField :label="t.where" :label-for="false">
        <template #default="{ labelId }">
          <div role="group" :aria-labelledby="labelId" :class="ui.place()">
            <icon-lucide-database :class="ui.placeIcon()" />
            <span :class="ui.placeLabel()">{{ destination }}</span>
          </div>
        </template>
      </AppFormField>

      <div v-if="state.kind === 'saving'" :class="ui.progress()" role="status">
        <div :class="ui.progressTrack()">
          <div :class="ui.progressBar()" :style="{ width: `${progress}%` }" />
        </div>
        <span :class="ui.progressText()">
          {{
            t.uploading({
              sent: formatStorageBytes(state.sentBytes),
              total: formatStorageBytes(state.totalBytes)
            })
          }}
        </span>
      </div>
      <AppAlert
        v-else-if="state.kind === 'error'"
        tone="error"
        :heading="errors[state.reason].heading"
        :description="errors[state.reason].description"
      />
      <p v-else :class="ui.note()">
        {{ t.note }}
      </p>
    </fieldset>
    <template #footer>
      <AppDialogCancel />
      <AppButton
        type="submit"
        color="primary"
        variant="solid"
        :loading="saving"
        :disabled="!name.trim()"
      >
        {{ t.action }}
      </AppButton>
    </template>
  </AppFormDialog>
</template>
