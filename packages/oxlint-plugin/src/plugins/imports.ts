import {
  noCwdRelativePaths,
  noDeepParentRelativeImports,
  noDeepParentRelativePaths,
  noFunctionAliasImports
} from '#oxlint-plugin/rules/imports'
import { definePlugin } from '@oxlint/plugins'

/** Open Canvas's imports and paths rules, named `@opencanvas/imports/<rule>`. Every rule is off until a configuration turns it on. */
export default definePlugin({
  meta: { name: '@opencanvas/imports' },
  rules: {
    'no-cwd-relative-paths': noCwdRelativePaths,
    'no-deep-parent-relative-imports': noDeepParentRelativeImports,
    'no-deep-parent-relative-paths': noDeepParentRelativePaths,
    'no-function-aliases': noFunctionAliasImports
  }
})
