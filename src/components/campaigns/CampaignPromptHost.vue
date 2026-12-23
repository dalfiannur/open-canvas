<script setup lang="ts">
import { useStore } from '@nanostores/vue'
import { computed } from 'vue'

import type { CampaignContent } from '@open-pencil/feedback/contract'
import { locale } from '@open-pencil/vue/i18n'

import { actOnCampaign, dismissCampaign, promptCampaign } from '@/app/campaigns'
import { campaignContent } from '@/app/campaigns/schedule'

import CampaignPrompt from './CampaignPrompt.vue'

/** The corner prompt, when a campaign is due this launch, in the app's language. */
const language = useStore(locale)

const content = computed<CampaignContent | null>(() => {
  const campaign = promptCampaign.value
  return campaign ? campaignContent(campaign, language.value) : null
})
</script>

<template>
  <CampaignPrompt
    v-if="promptCampaign && content"
    :content="content"
    :kind="promptCampaign.kind"
    @dismiss="dismissCampaign(promptCampaign, 'prompt')"
    @act="actOnCampaign(promptCampaign, 'prompt', content)"
  />
</template>
