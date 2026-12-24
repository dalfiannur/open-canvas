<script setup lang="ts">
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import type { ProviderConnectionTestFailureReason } from '@/app/ai/models/connection-test'
import AppButton from '@/components/ui/button/AppButton.vue'
import statusTheme from '@/theme/feedback/status'

interface ProviderConnectionTestButtonProps {
  status: 'idle' | 'testing' | 'success' | 'error'
  reason?: ProviderConnectionTestFailureReason | null
  /** The result in place of the model messages, for services that are not models. */
  message?: string
  disabled?: boolean
}

const {
  status,
  reason,
  message,
  disabled = false
} = defineProps<ProviderConnectionTestButtonProps>()
const emit = defineEmits<{ test: [] }>()
const ai = useMessages('ai')
const common = useMessages('common')
const settings = useMessages('settings')

const failures = computed<Record<Exclude<ProviderConnectionTestFailureReason, 'unknown'>, string>>(
  () => ({
    'missing-api-key': ai.value.connectionTestMissingAPIKey,
    'missing-sign-in': ai.value.connectionTestMissingSignIn,
    'missing-base-url': ai.value.connectionTestMissingBaseURL,
    'missing-model': ai.value.connectionTestMissingModel,
    'invalid-base-url': ai.value.connectionTestInvalidBaseURL,
    auth: ai.value.connectionTestAuthFailed,
    'sign-in-expired': ai.value.connectionTestSignInExpired,
    'plan-forbidden': ai.value.connectionTestPlanForbidden,
    'insufficient-credit': ai.value.connectionTestInsufficientCredit,
    'model-not-found': ai.value.connectionTestModelNotFound,
    'api-type': ai.value.connectionTestAPITypeMismatch,
    'browser-network': ai.value.connectionTestBrowserNetworkFailed,
    network: ai.value.connectionTestNetworkFailed,
    'cloud-unavailable': ai.value.cloudAIUnavailable,
    'cloud-credits-exhausted': ai.value.connectionTestCloudCreditsExhausted,
    'missing-endpoint': settings.value.connectionTestMissingEndpoint,
    'endpoint-not-ready': settings.value.connectionTestEndpointNotReady,
    'no-tool-calling': settings.value.connectionTestNoToolCalling
  })
)

const resultMessage = computed(() => {
  if (status !== 'success' && status !== 'error') return null
  if (message) return message
  if (status === 'success') return ai.value.connectionTestSuccess
  if (!reason || reason === 'unknown') return ai.value.connectionTestUnknownFailed
  return failures.value[reason]
})

const isTesting = computed(() => status === 'testing')
const resultTone = computed(() => (status === 'success' ? 'success' : 'error'))
const statusStyles = computed(() => tv(statusTheme)({ tone: resultTone.value }))
</script>

<template>
  <div class="flex flex-col gap-1">
    <AppButton
      class="self-start"
      variant="outline"
      data-test-id="provider-test-connection"
      :loading="isTesting"
      :disabled="disabled"
      @click="emit('test')"
    >
      <template #leading><icon-lucide-plug-zap class="size-3" /></template>
      {{ isTesting ? common.testingConnection : common.testConnection }}
    </AppButton>

    <p
      v-if="resultMessage"
      :data-tone="resultTone"
      :class="statusStyles.text()"
      data-test-id="provider-test-connection-result"
    >
      {{ resultMessage }}
    </p>
  </div>
</template>
