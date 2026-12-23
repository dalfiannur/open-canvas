import dedent from 'dedent'

import { APP_VERSION } from '@/app/runtime/version'

import { MCP_INSTALL_COMMAND, type MCPFailure } from './failure'

/**
 * Markdown to paste into the agent the person connects over MCP, asking it to update the server
 * they run for a build of the app that cannot start one. Written for the agent, so it stays in
 * English.
 */
export function mcpServerSetupPrompt(failure: MCPFailure): string {
  return dedent`
    Help me update Open Canvas's MCP server so you can work on my designs in Open Canvas, an open-source design editor. This build of Open Canvas cannot start programs, so I run the server myself from its npm package, and its version must match the app. Open Canvas found version ${failure.detail ?? 'an older version'} running, which does not match.

    Please do this for me:

    1. Install the version that matches my app: \`${MCP_INSTALL_COMMAND}\`. If Node.js or npm is missing, tell me how to install it. If npm fails with a permission error (EACCES), set up a global npm folder in my home directory (for example \`npm config set prefix ~/.npm-global\` and add \`~/.npm-global/bin\` to my PATH) and install again; use sudo only if I agree.
    2. Confirm that \`openpencil-mcp-http --version\` prints ${APP_VERSION}. If the command is not found, check that the global npm folder is on my PATH and tell me how to add it.
    3. Stop the old server if it is still running, and start \`openpencil-mcp-http\`.

    Then tell me what you did. I will press "Restart MCP server" in Open Canvas's Settings → MCP afterwards.
  `
}
