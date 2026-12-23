<script setup lang="ts">
import { compact } from 'es-toolkit/array'
import { computed } from 'vue'

import { useMessages } from '@open-pencil/vue/i18n'

import {
  MCP_INSTALL_COMMAND,
  restartFixesMCPFailure,
  type MCPFailure,
  type MCPFailureCode
} from '@/app/automation/mcp/failure'
import { mcpServerSetupPrompt } from '@/app/automation/mcp/setup-prompt'
import { APP_VERSION } from '@/app/runtime/version'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppCopyButton from '@/components/ui/button/AppCopyButton.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppAlertDetails from '@/components/ui/feedback/AppAlertDetails.vue'
import AppCopyField from '@/components/ui/input/AppCopyField.vue'

// The alert carries the fix: a command to run by hand, or restart where that is what fixes it;
// the section header hides its own Restart while the alert offers one.
const {
  failure,
  restarting = false,
  externallyManaged = false
} = defineProps<{
  failure: MCPFailure
  restarting?: boolean
  externallyManaged?: boolean
}>()
const emit = defineEmits<{ restart: [] }>()
const restartFixes = computed(() => restartFixesMCPFailure(failure))

const automation = useMessages('automation')
const common = useMessages('common')

/** Only a server the person runs can be outdated, so they or their agent update it. */
const manualCommand = computed(() => (failure.code === 'outdated' ? MCP_INSTALL_COMMAND : null))

/** Translated copy for each reason; the technical detail stays secondary. */
const copy$ = computed(() => {
  const messages = automation.value
  const map: Record<MCPFailureCode, { heading: string; description: string }> = {
    outdated: {
      heading: messages.mcpFailureOutdated,
      description: messages.mcpFailureOutdatedHint({
        running: failure.detail ? `v${failure.detail}` : 'an older version',
        version: `v${APP_VERSION}`
      })
    },
    'permission-denied': {
      heading: messages.mcpFailurePermission,
      description: messages.mcpFailurePermissionHint
    },
    exited: { heading: messages.mcpFailureExited, description: messages.mcpFailureExitedHint },
    'port-in-use': {
      heading: messages.mcpFailurePortInUse({ port: failure.detail ?? '' }),
      description: messages.mcpFailurePortInUseHint
    },
    timeout: { heading: messages.mcpFailureTimeout, description: messages.mcpFailureTimeoutHint },
    rejected: {
      heading: messages.mcpFailureRejected,
      description: messages.mcpFailureRejectedHint
    },
    malformed: {
      heading: messages.mcpFailureMalformed,
      description: messages.mcpFailureMalformedHint
    },
    unreachable: {
      heading: messages.mcpFailureUnreachable,
      description: messages.mcpFailureUnreachableHint({
        endpoint: failure.detail ?? 'the local server'
      })
    },
    unknown: { heading: messages.mcpFailureUnknown, description: messages.mcpFailureUnknownHint }
  }
  return map[failure.code]
})

/**
 * Reasons whose cause already appears in the guidance, so repeating the same
 * value under Details would only add noise.
 */
const EXPLAINED_REASONS: ReadonlySet<MCPFailureCode> = new Set([
  'outdated',
  'port-in-use',
  'rejected',
  'unreachable'
])

const detail = computed(() =>
  EXPLAINED_REASONS.has(failure.code) ? null : failure.detail?.trim() || null
)

/** What a bug report needs: the failure's code and its detail. */
const details = computed(() =>
  compact([`code=${failure.code}`, failure.detail ? `detail=${failure.detail}` : null]).join('\n')
)
</script>

<template>
  <AppAlert
    tone="error"
    :heading="copy$.heading"
    :description="copy$.description"
    data-test-id="settings-mcp-failure"
  >
    <template v-if="manualCommand || detail" #details>
      <!-- Guidance reads like the description; only the heading carries the error colour. -->
      <div class="flex flex-col gap-2 leading-relaxed text-surface">
        <template v-if="manualCommand">
          <p>{{ automation.mcpInstallByHand }}</p>
          <AppCopyField
            :value="manualCommand"
            :copy-label="common.copy"
            :copied-label="common.copied"
            data-test-id="settings-mcp-install-command"
          />
        </template>
        <AppAlertDetails
          v-if="detail"
          :label="automation.mcpFailureDetails"
          :detail="detail"
          data-test-id="settings-mcp-failure-details"
        />
      </div>
    </template>
    <template #actions>
      <AppCopyButton
        v-if="manualCommand"
        :value="mcpServerSetupPrompt(failure)"
        :label="automation.mcpCopyAgentPrompt"
        :copied-label="common.copied"
        size="xs"
        color="primary"
        variant="solid"
        data-test-id="settings-mcp-copy-agent-prompt"
      />
      <AppButton
        v-if="restartFixes"
        size="xs"
        color="primary"
        variant="solid"
        :disabled="externallyManaged"
        :loading="restarting"
        data-test-id="settings-mcp-restart"
        @click="emit('restart')"
        >{{ externallyManaged ? automation.externallyManaged : automation.restart }}</AppButton
      >
      <AppCopyButton
        :value="details"
        :label="automation.mcpFailureCopy"
        :copied-label="common.copied"
        size="xs"
        variant="outline"
      />
    </template>
  </AppAlert>
</template>
