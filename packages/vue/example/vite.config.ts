import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

import { openCanvas } from '@opencanvas/core/node/vite'

export default defineConfig({
  plugins: [vue(), openCanvas()],
  server: {
    port: 3333
  }
})
