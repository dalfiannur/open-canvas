import fsd from '@feature-sliced/steiger-plugin'
import { defineConfig } from 'steiger'

import { openCanvasArchitecturePlugin } from './tools/checks/architecture/src/steiger-rules/index.ts'

// Open Canvas is not laid out as canonical Feature-Sliced Design layers.
// Keep Steiger focused on project-specific architecture boundaries instead of
// enabling fsd.configs.recommended, which treats src/ and packages/ as FSD layer typos.
export default defineConfig([
  fsd.plugin,
  openCanvasArchitecturePlugin,
  {
    ignores: [
      '.claude/**',
      // Generated, such as the sources tools/generate/kits installs.
      '.cache/**',
      'node_modules/**',
      'dist/**',
      'desktop/**',
      'public/**',
      'scratch/**',
      'demo-recordings/**'
    ]
  },
  {
    rules: {
      'opencanvas/prefer-domain-folders-over-filename-prefixes': 'error',
      'opencanvas/strict-test-file-placement': 'error',
      'opencanvas/no-unit-assertions-in-e2e': 'error',
      'opencanvas/no-e2e-imports-in-unit-tests': 'error',
      'opencanvas/no-root-markdown-clutter': 'error',
      'opencanvas/no-prototype-or-generated-imports': 'error',
      'opencanvas/no-property-panel-imports-in-canvas': 'error',
      'opencanvas/no-app-imports-in-workspace-packages': 'error',
      'opencanvas/no-package-internals-in-app': 'error',
      'opencanvas/no-foreign-package-local-aliases': 'error',
      'opencanvas/no-app-imports-components-or-views': 'error',
      'opencanvas/no-components-import-views': 'error',
      'opencanvas/no-views-imported-outside-entry': 'error',
      'opencanvas/no-editor-imports-in-metrics': 'error',
      'opencanvas/sdk-only-imports-in-embed': 'error',
      'opencanvas/no-tailwind-variants-in-themes': 'error',
      'opencanvas/no-non-ui-imports-in-shared-ui': 'error',
      'opencanvas/no-app-imports-in-shared-ui': 'error',
      'opencanvas/no-property-panel-internals-outside-panel': 'error',
      'opencanvas/no-production-test-ids-in-shared-layers': 'error',
      'opencanvas/no-native-title-attributes-in-vue': 'error',
      'opencanvas/no-ui-imports-in-core': 'error',
      'opencanvas/no-graph-builders-in-front-ends': 'error',
      'opencanvas/scripts-are-entrypoint-shims': 'error',
      'opencanvas/strict-tools-layout': 'error',
      'opencanvas/unique-component-names': 'error',
      'opencanvas/multi-word-component-names': 'error'
    }
  }
])
