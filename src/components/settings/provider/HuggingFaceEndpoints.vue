<script setup lang="ts">
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { EndpointListStatus } from '@/app/ai/models/settings/profile-editor/hugging-face'
import type {
  EndpointAction,
  EndpointRef,
  EndpointState,
  InferenceEndpoint
} from '@/app/ai/providers/huggingface/api'
import ProviderSettingsField from '@/components/settings/provider/ProviderSettingsField.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppBadge from '@/components/ui/feedback/AppBadge.vue'
import AppCombobox from '@/components/ui/select/AppCombobox.vue'

/** Which of the account's Inference Endpoints a Hugging Face model runs on. */
const {
  status,
  failure,
  chatEndpoints,
  imageEndpoints,
  selected = null,
  selectedImage = null,
  imageRef = '',
  acting = false,
  waking = null,
  error
} = defineProps<{
  status: EndpointListStatus
  /** Why the list or the last action failed, in the service's words. */
  failure: string
  chatEndpoints: InferenceEndpoint[]
  imageEndpoints: InferenceEndpoint[]
  selected?: InferenceEndpoint | null
  selectedImage?: InferenceEndpoint | null
  imageRef?: string
  acting?: boolean
  waking?: EndpointRef | null
  /** The form's message for a missing choice. */
  error?: string
}>()

const emit = defineEmits<{
  reload: []
  select: [ref: EndpointRef]
  selectImage: [ref: EndpointRef]
  act: [ref: EndpointRef, action: EndpointAction]
}>()

const settings = useMessages('settings')
const common = useMessages('common')

/** The image picker's entry for no endpoint; a combobox holds no empty value. */
const NONE = '__none__'

const stateLabels = computed<Record<EndpointState, string>>(() => ({
  running: settings.value.endpointRunning,
  scaledToZero: settings.value.endpointScaledToZero,
  paused: settings.value.endpointPaused,
  pending: settings.value.endpointStarting,
  initializing: settings.value.endpointStarting,
  updating: settings.value.endpointUpdating,
  updateFailed: settings.value.endpointFailed,
  failed: settings.value.endpointFailed
}))

const toOption = (endpoint: InferenceEndpoint) => ({
  value: endpoint.ref,
  label: endpoint.ref,
  description: endpoint.repository,
  meta: stateLabels.value[endpoint.state]
})
const chatOptions = computed(() => chatEndpoints.map(toOption))
const imageOptions = computed(() => [
  { value: NONE, label: settings.value.imageEndpointNone },
  ...imageEndpoints.map(toOption)
])

const statusNotice = computed(() => {
  if (status === 'missing-token') return settings.value.endpointsNeedToken
  if (status === 'loading') return settings.value.endpointsLoading
  if (status === 'ready' && chatEndpoints.length === 0) return settings.value.endpointsEmpty
  return null
})

/** The chosen endpoints, each with what can be done about its state. */
const controls = computed(() =>
  [selected, selectedImage].flatMap((endpoint) => {
    if (!endpoint) return []
    const { state } = endpoint
    const starting = waking === endpoint.ref && state !== 'running'
    return [
      {
        endpoint,
        label: starting ? settings.value.endpointStarting : stateLabels.value[state],
        running: state === 'running',
        wake: !starting && (state === 'scaledToZero' || state === 'paused'),
        wakeLabel: state === 'paused' ? settings.value.endpointResume : settings.value.endpointWake,
        scaleToZero: state === 'running',
        pause: state === 'running' || state === 'scaledToZero'
      }
    ]
  })
)
</script>

<template>
  <div class="flex flex-col gap-3" data-test-id="settings-hugging-face">
    <ProviderSettingsField
      v-slot="{ control }"
      :label="settings.endpoint"
      :hint="settings.endpointHint"
      :error="error"
    >
      <AppCombobox
        v-bind="control"
        :model-value="selected?.ref ?? ''"
        :options="chatOptions"
        :label="settings.endpoint"
        :placeholder="settings.endpointPlaceholder"
        :search-placeholder="settings.endpointSearch"
        :empty-label="common.noResults"
        data-test-id="settings-hugging-face-endpoint"
        @update:model-value="emit('select', String($event))"
      />
    </ProviderSettingsField>

    <ProviderSettingsField
      v-if="imageEndpoints.length"
      v-slot="{ control }"
      :label="settings.imageEndpoint"
      :hint="settings.imageEndpointHint"
    >
      <AppCombobox
        v-bind="control"
        :model-value="imageRef || NONE"
        :options="imageOptions"
        :label="settings.imageEndpoint"
        :search-placeholder="settings.endpointSearch"
        :empty-label="common.noResults"
        data-test-id="settings-hugging-face-image-endpoint"
        @update:model-value="emit('selectImage', $event === NONE ? '' : String($event))"
      />
    </ProviderSettingsField>

    <ul v-if="controls.length" class="flex flex-col gap-2">
      <li
        v-for="item in controls"
        :key="item.endpoint.ref"
        class="flex flex-wrap items-center gap-2 text-xs"
        data-test-id="settings-hugging-face-status"
      >
        <span class="min-w-0 truncate text-muted">{{ item.endpoint.ref }}</span>
        <AppBadge
          :ui="{ base: item.running ? 'bg-success/10 text-success' : 'bg-hover text-muted' }"
        >
          {{ item.label }}
        </AppBadge>
        <span class="ms-auto flex gap-1">
          <AppButton
            v-if="item.wake"
            size="xs"
            variant="outline"
            :disabled="acting"
            @click="emit('act', item.endpoint.ref, 'resume')"
          >
            {{ item.wakeLabel }}
          </AppButton>
          <AppButton
            v-if="item.scaleToZero"
            size="xs"
            variant="outline"
            :disabled="acting"
            @click="emit('act', item.endpoint.ref, 'scale-to-zero')"
          >
            {{ settings.endpointScaleToZero }}
          </AppButton>
          <AppButton
            v-if="item.pause"
            size="xs"
            variant="outline"
            :disabled="acting"
            @click="emit('act', item.endpoint.ref, 'pause')"
          >
            {{ settings.endpointPause }}
          </AppButton>
        </span>
      </li>
    </ul>

    <p v-if="statusNotice" class="text-xs leading-relaxed text-muted">{{ statusNotice }}</p>
    <p v-if="failure" class="text-xs leading-relaxed text-error" role="alert">{{ failure }}</p>
    <AppButton
      class="self-start"
      size="xs"
      variant="outline"
      :loading="status === 'loading'"
      @click="emit('reload')"
    >
      {{ settings.endpointsReload }}
    </AppButton>
  </div>
</template>
