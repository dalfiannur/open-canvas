<script setup lang="ts">
import IconArrowRight from '~icons/lucide/arrow-right'
import IconDownload from '~icons/lucide/download'
import IconGithub from '~icons/lucide/github'
import IconProductHunt from '~icons/simple-icons/producthunt'

import { LINKS } from '../content/links'
import { useLandingMessages, useLocalePath } from '../content/messages'
import ActionButton from '../ui/ActionButton.vue'

const messages = useLandingMessages()
const localePath = useLocalePath()
</script>

<template>
  <section class="hero">
    <a class="launch" :href="LINKS.productHunt">
      <IconProductHunt class="launch-logo" aria-hidden="true" />
      {{ messages.hero.productHunt }}
      <IconArrowRight class="launch-arrow" aria-hidden="true" />
    </a>
    <h1>{{ messages.hero.title }}</h1>
    <p class="lede">{{ messages.hero.lede }}</p>
    <div class="landing-actions">
      <ActionButton :href="localePath(LINKS.downloadPage)" :icon="IconDownload" primary>
        {{ messages.hero.download }}
      </ActionButton>
      <ActionButton :href="LINKS.github" :icon="IconGithub">{{
        messages.hero.github
      }}</ActionButton>
    </div>
  </section>
</template>

<style scoped>
.hero {
  padding-top: 72px;
}

.launch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 28px;
  padding: 6px 12px 6px 7px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 999px;
  background: var(--vp-c-bg-soft);
  color: var(--vp-c-text-1);
  font-size: 13px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  text-decoration: none;
  transition: border-color 0.2s ease;
}

.launch:hover {
  border-color: var(--vp-c-text-3);
}

.launch-logo {
  flex: none;
  width: 18px;
  height: 18px;
  /* Product Hunt's own orange. */
  color: #da552f;
}

.launch-arrow {
  width: 14px;
  height: 14px;
  color: var(--vp-c-text-3);
  transition: transform 0.2s ease;
}

.launch:hover .launch-arrow {
  transform: translateX(3px);
}

h1 {
  font-size: clamp(36px, 6vw, 64px);
  font-weight: 700;
  letter-spacing: -0.03em;
  line-height: 1.05;
}

.lede {
  max-width: 640px;
  margin-top: 20px;
  color: var(--vp-c-text-2);
  font-size: clamp(16px, 2vw, 19px);
  line-height: 1.55;
}

@media (max-width: 860px) {
  .hero {
    padding-top: 40px;
  }
}

/* The narrowest phones: keep the pill on one line in every locale. */
@media (max-width: 400px) {
  .launch {
    font-size: 12px;
  }

  .launch-arrow {
    display: none;
  }
}
</style>
