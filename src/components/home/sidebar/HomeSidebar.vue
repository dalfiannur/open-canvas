<script setup lang="ts">
import { useMessages } from '@open-pencil/vue/i18n'

import type { HomeLocation } from '@/app/home/location'
import IconButton from '@/components/ui/button/IconButton.vue'
import { sideList } from '@/components/ui/list/side-list'

/**
 * Where the home tab can show documents from: recent files and the storage bucket; Settings sits
 * at its foot, as the editor's gear sits beside the file name.
 */
const { active, storage } = defineProps<{
  active: HomeLocation
  /** The storage bucket, or a prompt to set it up. */
  storage: { label: string; detail: string }
}>()

const emit = defineEmits<{
  select: [location: HomeLocation]
  storageSettings: []
  settings: []
}>()

const ui = sideList()
const t = useMessages('home')
const settings = useMessages('settings')
</script>

<template>
  <nav :class="ui.root()" :aria-label="t.locations">
    <div :class="ui.scroll()">
      <div :class="ui.group()">
        <button
          type="button"
          :class="ui.item()"
          :data-active="active.kind === 'recent'"
          @click="emit('select', { kind: 'recent' })"
        >
          <icon-lucide-clock :class="ui.icon()" />
          <span :class="ui.label()">{{ t.recent }}</span>
        </button>
      </div>

      <div :class="ui.group()">
        <div :class="ui.header()">
          <span :class="ui.title()">{{ t.storage }}</span>
          <IconButton :label="t.storageSettings" @click="emit('storageSettings')">
            <icon-lucide-settings-2 class="size-3.5" />
          </IconButton>
        </div>
        <div :class="ui.items()">
          <button
            type="button"
            :class="ui.item()"
            :data-active="active.kind === 'storage'"
            @click="emit('select', { kind: 'storage' })"
          >
            <icon-lucide-database :class="ui.icon()" />
            <span :class="ui.label()">{{ storage.label }}</span>
            <span :class="ui.trailing()">{{ storage.detail }}</span>
          </button>
        </div>
      </div>
    </div>

    <div :class="ui.footer()">
      <button
        type="button"
        data-test-id="home-settings-trigger"
        :class="ui.item()"
        @click="emit('settings')"
      >
        <icon-lucide-settings :class="ui.icon()" />
        <span :class="ui.label()">{{ settings.title }}</span>
      </button>
    </div>
  </nav>
</template>
