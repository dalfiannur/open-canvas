import { type ACPAgentDef } from '@open-pencil/core/constants'

import { isSignedIn } from '@/app/ai/agents/acp/auth/status'
import { MCP_INSTALL_COMMAND } from '@/app/automation/mcp/failure'
import { detectUserAgent } from '@/app/tauri/command'

import { type AgentAccount } from './accounts'
import { agentInstallCommand } from './companions'
import { type DetectedAgent, type DiscoveryError } from './discovery'

/** What setup knows about one coding agent. */
export interface AgentSetupState {
  /** False where agents cannot run, so only manual instructions apply. */
  supported: boolean
  /** A check has finished, so a later one keeps showing its results. */
  checked: boolean
  scanning: boolean
  detected: DetectedAgent | null
  /** npm, which one-click installation runs. */
  npm: boolean
  /** Installing the agent's adapter needs administrator rights; absent means no. */
  adapterNeedsAdmin?: boolean
  installingAgent: boolean
  error: DiscoveryError | null
  /** The account the agent uses, read from the agent once its adapter is installed. */
  account?: AgentAccount
}

/** What setup knows about Pi: the Harness companion that runs it and Pi's own settings. */
export interface PiSetupState {
  supported: boolean
  checked: boolean
  scanning: boolean
  /** The `openpencil-harness` companion that runs Pi. */
  companion: boolean
  companionOutdated: boolean
  companionCommand: string
  npm: boolean
  /** Installing the companion needs administrator rights; absent means no. */
  companionNeedsAdmin?: boolean
  /**
   * One click can install or update the companion with the package manager that would run,
   * which may be Bun without npm; absent means npm decides.
   */
  companionInstallable?: boolean
  installingCompanion: boolean
  /** The default model set in Pi, used unless Open Canvas names another. */
  defaultModel: string | null
  /** Pi keeps sign-ins; null until read or where they cannot be read. */
  signedIn?: boolean | null
  error: DiscoveryError | null
}

/** An Open Canvas companion as setup presents it, with the one-click fix that applies. */
export interface CompanionCheck {
  /** Installed and matching this app. */
  ready: boolean
  outdated: boolean
  installing: boolean
  /** Absent once ready, and where one-click installation cannot run or needs administrator rights. */
  action: 'install' | 'update' | null
}

/** Why setup cannot finish on its own, in the order the person should address it. */
export type SetupProblem = 'needs-npm' | 'needs-admin' | 'install-failed' | 'lookup-failed'

function companionCheck(
  installed: boolean,
  outdated: boolean,
  installing: boolean,
  npm: boolean
): CompanionCheck {
  const ready = installed && !outdated
  if (ready || !npm) return { ready, outdated, installing, action: null }
  return { ready, outdated, installing, action: outdated ? 'update' : 'install' }
}

/** One-click availability: what discovery reports, or npm without administrator rights. */
function oneClickInstallable(
  installable: boolean | undefined,
  npm: boolean,
  admin: boolean
): boolean {
  return installable ?? (npm && !admin)
}

function setupProblem(
  error: DiscoveryError | null,
  needsNpm: boolean,
  installError: DiscoveryError,
  needsAdmin = false
): SetupProblem | null {
  if (error === 'npm' || needsNpm) return 'needs-npm'
  if (error === 'npm-admin' || needsAdmin) return 'needs-admin'
  if (error === installError) return 'install-failed'
  if (error === 'lookup') return 'lookup-failed'
  return null
}

/** A coding agent's setup: its CLI and adapter, and what to run by hand. */
export interface AgentSetupView {
  /** The adapter can be installed with one click. */
  canInstallAdapter: boolean
  busy: boolean
  problem: SetupProblem | null
  /** The agent's command for where one-click installation cannot help. */
  manualAgentCommand: string | null
  /**
   * The command for the MCP server the person runs, where the app cannot start programs; null
   * where the app runs its own.
   */
  manualServerCommand: string | null
  /** The agent's account; null where the agent cannot run yet or does not report one. */
  account: AgentAccountView | null
  /**
   * The program on PATH under the adapter's name is another adapter, such as an older one
   * published under another package, so it neither reports nor signs in to the account.
   */
  adapterMismatch: boolean
}

/** The agent's account as setup shows it. */
export interface AgentAccountView {
  state: 'checking' | 'signed-in' | 'signed-out' | 'signing-in' | 'unknown'
  /** The plan or login type the agent names, such as "Claude Max". */
  label: string | null
  /** The account's email, or the agent's own detail line. */
  detail: string | null
  /** One click can sign in, through the agent's own login. */
  canSignIn: boolean
  /** A sign-in page to open by hand while signing in. */
  signInURL: string | null
  acceptsCode: boolean
  error: AgentAccount['error']
  /**
   * Whether a signed-in agent's session reached Open Canvas's tools; null when signed out or when
   * the MCP server cannot report it.
   */
  tools: AgentToolsView | null
}

/** A signed-in agent's connection to Open Canvas's tools. */
export interface AgentToolsView {
  state: 'checking' | 'connected' | 'unreachable'
  /** The agent's own error, untranslated. */
  reason: string | null
}

function toolsView(account: AgentAccount, signedIn: boolean): AgentToolsView | null {
  if (!signedIn) return null
  if (account.checking) return { state: 'checking', reason: null }
  const tools = account.tools
  if (tools?.connected === true) return { state: 'connected', reason: null }
  if (tools?.connected !== false) return null
  return { state: 'unreachable', reason: tools.reason }
}

function accountState(account: AgentAccount): AgentAccountView['state'] | null {
  if (account.signingIn) return 'signing-in'
  if (account.status === undefined) {
    if (account.checking) return 'checking'
    return account.error ? 'unknown' : null
  }
  if (account.status === null) return account.error ? 'unknown' : null
  return isSignedIn(account.status) ? 'signed-in' : 'signed-out'
}

function accountView(setup: AgentSetupState, mismatch: boolean): AgentAccountView | null {
  const account = setup.account
  if (!account || mismatch || setup.detected?.status !== 'available') return null
  const state = accountState(account)
  if (!state) return null
  const status = account.status
  const signedIn = state === 'signed-in'
  return {
    state,
    label: signedIn ? (status?.label ?? null) : null,
    detail: signedIn ? (status?.account?.email ?? status?.detail ?? null) : null,
    canSignIn: state === 'signed-out' && account.canSignIn,
    signInURL: account.signInURL,
    acceptsCode: account.acceptsCode,
    error: account.error,
    tools: toolsView(account, signedIn)
  }
}

function adapterMismatch(agent: ACPAgentDef, setup: AgentSetupState): boolean {
  const adapter = setup.account?.adapter
  return Boolean(agent.adapterPackage && adapter && adapter.name !== agent.adapterPackage)
}

/** The agent's install command to run by hand, or null where one click installs its adapter. */
function manualAgentCommand(
  agent: ACPAgentDef,
  setup: AgentSetupState,
  userAgent: string = detectUserAgent()
): string | null {
  const windows = userAgent.includes('Windows')
  const command = agentInstallCommand(agent, windows)
  if (!command || setup.detected?.status === 'available') return null
  const admin = setup.adapterNeedsAdmin === true
  const oneClick = setup.supported && setup.npm && !admin && setup.error !== 'install'
  if (oneClick && agent.adapterPackage) return null
  return admin && !windows ? `sudo ${command}` : command
}

export function agentSetupView(
  agent: ACPAgentDef,
  setup: AgentSetupState,
  userAgent: string = detectUserAgent()
): AgentSetupView {
  const adapterAdmin = setup.adapterNeedsAdmin === true
  const status = setup.detected?.status
  const needsNpm = !setup.npm && status === 'needs-adapter'
  const needsAdmin = status === 'needs-adapter' && adapterAdmin
  const mismatch = status === 'available' && adapterMismatch(agent, setup)
  return {
    canInstallAdapter: status === 'needs-adapter' && setup.npm && !adapterAdmin,
    busy: setup.installingAgent,
    problem: setupProblem(setup.error, needsNpm, 'install', needsAdmin),
    manualAgentCommand: mismatch
      ? agentInstallCommand(agent, userAgent.includes('Windows'))
      : manualAgentCommand(agent, setup, userAgent),
    manualServerCommand: setup.supported ? null : MCP_INSTALL_COMMAND,
    account: accountView(setup, mismatch),
    adapterMismatch: mismatch
  }
}

/** Pi's setup: the Harness companion and what to run by hand. */
export interface PiSetupView {
  companion: CompanionCheck
  busy: boolean
  problem: SetupProblem | null
  manualCommands: string[]
}

export function piSetupView(setup: PiSetupState): PiSetupView {
  const admin = setup.companionNeedsAdmin === true
  const oneClick = oneClickInstallable(setup.companionInstallable, setup.npm, admin)
  const companion = companionCheck(
    setup.companion,
    setup.companionOutdated,
    setup.installingCompanion,
    oneClick
  )
  const missing = !companion.ready
  const needsAdmin = setup.checked && missing && admin
  // Only a command run by hand installs it.
  const manual = missing && (!oneClick || needsAdmin || setup.error === 'harness-install')
  return {
    companion,
    busy: setup.installingCompanion,
    problem: setupProblem(
      setup.error,
      setup.checked && !setup.npm && missing && !oneClick && !admin,
      'harness-install',
      needsAdmin
    ),
    manualCommands: [
      ...(manual ? [setup.companionCommand] : []),
      // Where the app cannot start programs, the person runs the MCP server too.
      ...(setup.supported ? [] : [MCP_INSTALL_COMMAND])
    ]
  }
}
