<script setup lang="ts">
import {
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from 'reka-ui'
import { tv } from 'tailwind-variants'

import { useMessages } from '@open-pencil/vue/i18n'

import type { HomeLocation } from '@/app/home/location'
import AppDropdownMenuRoot from '@/components/ui/menu/AppDropdownMenuRoot.vue'
import { menu } from '@/components/ui/menu/menu'
import homeLocationMenuTheme from '@/theme/home/location-menu'

const homeLocationMenu = tv(homeLocationMenuTheme)

/**
 * The home tab's locations on a phone, where the sidebar does not fit: the current one as a
 * button, and the same places as the sidebar in a menu.
 */
const { active, storage } = defineProps<{
  active: HomeLocation
  storage: { label: string; detail: string }
}>()

const emit = defineEmits<{ select: [location: HomeLocation] }>()

const ui = homeLocationMenu()
const menuUI = menu()
const t = useMessages('home')
</script>

<template>
  <AppDropdownMenuRoot>
    <DropdownMenuTrigger :class="ui.trigger()">
      <icon-lucide-clock v-if="active.kind === 'recent'" :class="ui.icon()" />
      <icon-lucide-database v-else :class="ui.icon()" />
      <span :class="ui.label()">{{ active.kind === 'recent' ? t.recent : storage.label }}</span>
      <icon-lucide-chevron-down :class="ui.chevron()" />
    </DropdownMenuTrigger>
    <DropdownMenuPortal>
      <DropdownMenuContent
        side="bottom"
        align="start"
        :side-offset="4"
        :class="[menuUI.content(), ui.content()]"
      >
        <DropdownMenuItem
          :class="menuUI.item({ justify: 'start' })"
          @select="emit('select', { kind: 'recent' })"
        >
          <icon-lucide-clock :class="menuUI.icon()" />
          <span :class="ui.itemLabel()">{{ t.recent }}</span>
          <icon-lucide-check v-if="active.kind === 'recent'" :class="ui.check()" />
        </DropdownMenuItem>
        <DropdownMenuSeparator :class="menuUI.separator()" />
        <DropdownMenuItem
          :class="menuUI.item({ justify: 'start' })"
          @select="emit('select', { kind: 'storage' })"
        >
          <icon-lucide-database :class="menuUI.icon()" />
          <span :class="ui.itemLabel()">{{ storage.label }}</span>
          <icon-lucide-check v-if="active.kind === 'storage'" :class="ui.check()" />
          <span v-else :class="ui.count()">{{ storage.detail }}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenuPortal>
  </AppDropdownMenuRoot>
</template>
