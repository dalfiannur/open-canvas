import {
  noDynamicHTMLRule,
  noSecretInQueryRule,
  noSecretLoggingRule,
  noUnvalidatedRouteParamsRule
} from '#oxlint-plugin/rules/security'
import { definePlugin } from '@oxlint/plugins'

/** Open Canvas's security rules, named `@opencanvas/security/<rule>`. Every rule is off until a configuration turns it on. */
export default definePlugin({
  meta: { name: '@opencanvas/security' },
  rules: {
    'no-dynamic-html': noDynamicHTMLRule,
    'no-secret-in-query': noSecretInQueryRule,
    'no-secret-logging': noSecretLoggingRule,
    'no-unvalidated-route-params': noUnvalidatedRouteParamsRule
  }
})
