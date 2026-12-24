<script setup lang="ts">
import { ref } from 'vue'

import {
  generateImageForSize,
  GenerationRefusedError,
  MAX_GENERATION_PROMPT_LENGTH
} from '@open-pencil/core/tools'
import { useMessages } from '@open-pencil/vue/i18n'

import { imageGenerationAvailable } from '@/app/ai/generation/state'
import { openSettingsDialog } from '@/app/settings/dialog'
import { toast } from '@/app/shell/ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppPlaceholder from '@/components/ui/feedback/AppPlaceholder.vue'
import AppTextarea from '@/components/ui/input/AppTextarea.vue'

/**
 * Asks the Design model's image provider for a picture of what the person describes, in the
 * proportions of the layer it will fill, and hands it back. Without a provider that draws images
 * it points to Settings instead.
 */
const { layerSize = null } = defineProps<{
  layerSize?: { width: number; height: number } | null
}>()
const emit = defineEmits<{ generated: [bytes: Uint8Array] }>()

const messages = useMessages('panels/pickers')
const prompt = ref('')
const generating = ref(false)

async function generate() {
  const text = prompt.value.trim()
  if (!text || generating.value) return
  generating.value = true
  try {
    const bytes = await generateImageForSize({
      prompt: text,
      width: layerSize?.width ?? 1,
      height: layerSize?.height ?? 1
    })
    emit('generated', bytes)
  } catch (error) {
    if (error instanceof GenerationRefusedError) {
      toast.error(error.message)
    } else {
      console.warn('Could not generate image', error)
      toast.error(messages.value.generateImageFailed)
    }
  } finally {
    generating.value = false
  }
}
</script>

<template>
  <form
    v-if="imageGenerationAvailable"
    class="space-y-2"
    data-test-id="fill-picker-generate-form"
    @submit.prevent="generate"
  >
    <AppTextarea
      v-model="prompt"
      :rows="3"
      :disabled="generating"
      :maxlength="MAX_GENERATION_PROMPT_LENGTH"
      :placeholder="messages.generateImagePrompt"
      :aria-label="messages.generateImagePrompt"
      data-test-id="fill-picker-generate-prompt"
    />
    <AppButton
      type="submit"
      size="sm"
      variant="solid"
      color="primary"
      class="w-full"
      :loading="generating"
      :disabled="!prompt.trim()"
      data-test-id="fill-picker-generate-submit"
    >
      {{ messages.generateImageSubmit }}
    </AppButton>
  </form>
  <AppPlaceholder
    v-else
    :label="messages.generateImageSetupHeading"
    :description="messages.generateImageSetupDescription"
    :fill="false"
    data-test-id="fill-picker-generate-setup"
  >
    <template #icon><icon-lucide-sparkles class="size-5" /></template>
    <template #action>
      <AppButton color="primary" variant="solid" @click="openSettingsDialog('ai')">{{
        messages.photoKeyAction
      }}</AppButton>
    </template>
  </AppPlaceholder>
</template>
