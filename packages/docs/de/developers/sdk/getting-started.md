---
title: Erste Schritte mit dem SDK
description: Binden Sie @opencanvas/vue ein, erstellen Sie einen Editor und richten Sie die Arbeitsfläche ein.
---

# Erste Schritte mit dem SDK

## Installation

```bash
bun add @opencanvas/core @opencanvas/vue @opencanvas/canvaskit
```

Die Zeichenfläche lädt zur Laufzeit `canvaskit.wasm` aus `@opencanvas/canvaskit/dist/` und die mitgelieferten Schriften; wie du sie bereitstellst, steht in [Serve the engine’s files](/developers/sdk/getting-started#serve-the-engine-s-files) (Englisch).

Das SDK befindet sich im Open Canvas-Monorepo und wird als Paket `@opencanvas/vue` veröffentlicht.

```ts
import { createEditor } from '@opencanvas/core'
import { provideEditor } from '@opencanvas/vue'
import { useCanvas } from '@opencanvas/vue/canvas/surface'
```

## Anwendungsebenen

Eine Anwendung auf Grundlage des SDK besteht aus drei Ebenen:

1. `@opencanvas/core` — die vom Framework unabhängige Editor-Engine;
2. `@opencanvas/vue` — Composables und Komponenten ohne vorgegebenes Erscheinungsbild für Vue;
3. die Anwendung — Gestaltung, Routing, Dateiverwaltung und produktspezifische Oberfläche.

## Minimale Einrichtung

### 1. Editor erstellen

```ts
import { createEditor } from '@opencanvas/core'

const editor = createEditor({
  width: 1200,
  height: 800,
})
```

### 2. Editor für untergeordnete Komponenten bereitstellen

```vue
<script setup lang="ts">
import { provideEditor } from '@opencanvas/vue'

import type { Editor } from '@opencanvas/core'

const props = defineProps<{
  editor: Editor
}>()

provideEditor(props.editor)
</script>

<template>
  <slot />
</template>
```

`provideEditor()` stellt die Editor-Instanz allen darunterliegenden Komponenten zur Verfügung. Die Dokumentation ruft diese Funktion direkt auf, da sie zur aktuellen öffentlichen API gehört.

### 3. Arbeitsfläche anbinden

```vue
<script setup lang="ts">
import { ref } from 'vue'

import { useCanvas } from '@opencanvas/vue/canvas/surface'
import { useEditor } from '@opencanvas/vue'

const canvasRef = ref<HTMLCanvasElement | null>(null)
const editor = useEditor()

useCanvas(canvasRef, editor)
</script>

<template>
  <canvas ref="canvasRef" class="size-full" />
</template>
```

## Composables verwenden

Nach dem Aufruf von `provideEditor()` können untergeordnete Komponenten die Auswahl auslesen und Editor-Befehle ausführen:

```ts
import { useEditorCommands } from '@opencanvas/vue/editor/commands'
import { useSelectionState } from '@opencanvas/vue/editor/selection-state'

const selection = useSelectionState()
const commands = useEditorCommands()
```

## Einfaches Beispiel

```vue
<script setup lang="ts">
import { ref } from 'vue'

import { useCanvas } from '@opencanvas/vue/canvas/surface'
import { useEditor } from '@opencanvas/vue'
import { useSelectionState } from '@opencanvas/vue/editor/selection-state'

const canvasRef = ref<HTMLCanvasElement | null>(null)
const editor = useEditor()
const { selectedCount } = useSelectionState()

useCanvas(canvasRef, editor, {
  onReady: () => {
    console.log('Canvas ready')
  },
})
</script>

<template>
  <div class="grid h-full grid-rows-[1fr_auto]">
    <canvas ref="canvasRef" class="size-full" />
    <div class="border-t px-3 py-2 text-xs text-muted">
      Ausgewählt: {{ selectedCount }}
    </div>
  </div>
</template>
```

## Nächste Schritte

- [Architektur](./architecture)
- [API-Referenz](./api/)
- [useEditor](./api/composables/use-editor)
- [useCanvas](./api/composables/use-canvas)
- [useMessages](/developers/sdk/api/composables/use-messages)
