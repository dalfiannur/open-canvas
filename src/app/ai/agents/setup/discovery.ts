import { computed, ref, shallowRef } from 'vue'

import { ACP_AGENTS, type ACPAgentDef, type ACPAgentID } from '@open-pencil/core/constants'

import {
  HARNESS_EXECUTABLE,
  HARNESS_INSTALL_TARGET,
  HARNESS_PACKAGE
} from '@/app/ai/agents/pi/companion'
import { canRunHostProcesses } from '@/app/tauri/capabilities'
import { detectUserAgent } from '@/app/tauri/command'

import {
  companionPackageManager,
  globalInstallCommand,
  isOutdatedCompanion,
  type PackageManager
} from './companions'
import {
  installAgentAdapter,
  installHarnessCompanion,
  lookupAgents,
  type AgentLookup
} from './native'
import { AgentNotInstalledError } from './not-installed'

export type DetectedAgent = {
  definition: ACPAgentDef
  cliPath: string | null
  adapterPath: string | null
  status: 'available' | 'needs-adapter' | 'not-installed'
}

/**
 * The executable to start and the `PATH` it starts with. The lookup's `PATH` includes folders
 * created after the app started, such as an installer's own; `null` keeps the app's `PATH`.
 */
export interface SpawnTarget {
  command: string
  searchPath: string | null
}

/**
 * The executable to spawn from a finished lookup. `null` means the lookup itself failed, so the
 * command is tried anyway. A lookup that did not find it refuses to start, so a missing agent is
 * reported as such rather than as a shell that exited.
 */
export function spawnCommandFromLookup(
  agent: ACPAgentDef,
  executables: AgentLookup['executables'] | null
): string {
  if (executables && !executables[agent.command]) throw new AgentNotInstalledError(agent)
  return agent.command
}

export async function resolveSpawnTarget(agent: ACPAgentDef): Promise<SpawnTarget> {
  try {
    const lookup = await lookupAgents()
    return {
      command: spawnCommandFromLookup(agent, lookup.executables),
      searchPath: lookup.searchPath
    }
  } catch (error) {
    if (error instanceof AgentNotInstalledError) throw error
    return { command: agent.command, searchPath: null }
  }
}

export function detectedAgents(lookup: AgentLookup): DetectedAgent[] {
  return ACP_AGENTS.map((definition) => {
    const cliPath = lookup.executables[definition.cliCommand ?? definition.command] ?? null
    const adapterPath = lookup.executables[definition.command] ?? null
    // An adapter package carries its agent, so it installs whether or not the CLI is there.
    const unavailableStatus = definition.adapterPackage ? 'needs-adapter' : 'not-installed'
    return {
      definition,
      cliPath,
      adapterPath,
      status: adapterPath ? 'available' : unavailableStatus
    }
  })
}

/** What went wrong in the last lookup or installation. */
export type DiscoveryError =
  | 'lookup'
  | 'install'
  | 'npm'
  | 'harness-install'
  /** npm's global folder needs administrator rights, which the app never asks for. */
  | 'npm-admin'

export function createAgentDiscovery(options: {
  enabled: boolean
  lookup: () => Promise<AgentLookup>
  install: (agent: ACPAgentDef) => Promise<void>
  installHarness?: (manager: PackageManager) => Promise<void>
}) {
  const snapshot = shallowRef<AgentLookup | null>(null)
  const scanning = ref(false)
  const installing = ref<ACPAgentID | 'harness' | null>(null)
  const error = ref<DiscoveryError | null>(null)
  let pending: Promise<void> | null = null
  const agents = computed(() => (snapshot.value ? detectedAgents(snapshot.value) : []))
  const availableAgents = computed(() =>
    agents.value.filter((agent) => agent.status === 'available')
  )
  const npmAvailable = computed(() => Boolean(snapshot.value?.executables.npm))
  /** A lookup has finished, so a later rescan can keep showing its results. */
  const checked = computed(() => snapshot.value !== null)
  // Checks read through functions so they see the snapshot of a rescan that just finished.
  function canInstallWith(manager: PackageManager): boolean {
    return Boolean(snapshot.value?.executables[manager])
  }
  /** npm installs global packages where this user cannot write, so only an administrator can. */
  function npmNeedsAdmin(): boolean {
    return snapshot.value?.npmGlobalWritable === false
  }
  /**
   * The package manager that installed a companion updates it, so the new copy replaces the
   * old one on PATH; another manager would install beside it and leave the old copy first.
   * A new install uses npm, or Bun when npm would need administrator rights.
   */
  function managerFor(executable: string): PackageManager {
    const path = snapshot.value?.executables[executable]
    if (path) return companionPackageManager(path)
    return npmNeedsAdmin() && canInstallWith('bun') ? 'bun' : 'npm'
  }
  /** Installing this companion would need administrator rights. */
  function needsAdmin(executable: string): boolean {
    return managerFor(executable) === 'npm' && npmNeedsAdmin()
  }
  function installCommand(target: string, executable: string): string {
    // Run by hand in the person's own terminal, which may find a manager the app cannot.
    return globalInstallCommand(target, managerFor(executable), {
      admin: needsAdmin(executable),
      windows: detectUserAgent().includes('Windows')
    })
  }
  function hasHarness(): boolean {
    return Boolean(snapshot.value?.executables[HARNESS_EXECUTABLE])
  }
  function harnessOutdated(): boolean {
    return hasHarness() && isOutdatedCompanion(snapshot.value?.versions[HARNESS_PACKAGE])
  }
  /** The Harness companion that runs Pi. */
  const harnessAvailable = computed(hasHarness)
  const harnessOutdatedVersion = computed(harnessOutdated)
  /** Commands to install or update a companion by hand, for the package manager that has it. */
  const harnessCommand = computed(() => installCommand(HARNESS_INSTALL_TARGET, HARNESS_EXECUTABLE))
  const harnessNeedsAdmin = computed(() => needsAdmin(HARNESS_EXECUTABLE))
  /** One click can install or update it, with the package manager that would run. */
  function installable(executable: string): boolean {
    return canInstallWith(managerFor(executable)) && !needsAdmin(executable)
  }
  const harnessInstallable = computed(() => installable(HARNESS_EXECUTABLE))
  /** Agent adapters always come from npm. */
  const adapterNeedsAdmin = computed(npmNeedsAdmin)

  function refresh(force = false): Promise<void> {
    if (!options.enabled) return Promise.resolve()
    if (pending) return force ? pending.then(() => refresh()) : pending
    scanning.value = true
    error.value = null
    pending = options
      .lookup()
      .then((result) => {
        snapshot.value = result
        return undefined
      })
      .catch(() => {
        error.value = 'lookup'
      })
      .finally(() => {
        scanning.value = false
        pending = null
      })
    return pending
  }

  async function install(id: ACPAgentID): Promise<void> {
    if (!options.enabled || installing.value) return
    const agent = agents.value.find((candidate) => candidate.definition.id === id)
    if (!agent?.definition.adapterPackage || agent.status !== 'needs-adapter') return
    if (!snapshot.value || !npmAvailable.value) {
      error.value = 'npm'
      return
    }
    if (npmNeedsAdmin()) {
      error.value = 'npm-admin'
      return
    }
    installing.value = id
    error.value = null
    try {
      await options.install(agent.definition)
      await refresh(true)
      if (
        agents.value.find((candidate) => candidate.definition.id === id)?.status !== 'available'
      ) {
        error.value = 'install'
      }
    } catch {
      error.value = 'install'
    } finally {
      installing.value = null
    }
  }

  async function setupHarness(): Promise<void> {
    if (!options.enabled || installing.value || !snapshot.value) return
    if (hasHarness() && !harnessOutdated()) return
    const manager = managerFor(HARNESS_EXECUTABLE)
    if (!canInstallWith(manager)) {
      error.value = manager === 'npm' ? 'npm' : 'harness-install'
      return
    }
    if (needsAdmin(HARNESS_EXECUTABLE)) {
      error.value = 'npm-admin'
      return
    }
    installing.value = 'harness'
    error.value = null
    try {
      if (!options.installHarness) throw new Error('Harness companion setup is unavailable.')
      await options.installHarness(manager)
      await refresh(true)
      if (!hasHarness() || harnessOutdated()) error.value = 'harness-install'
    } catch {
      error.value = 'harness-install'
    } finally {
      installing.value = null
    }
  }

  return {
    supported: options.enabled,
    agents,
    availableAgents,
    scanning,
    checked,
    installing,
    error,
    npmAvailable,
    harnessAvailable,
    harnessOutdated: harnessOutdatedVersion,
    harnessCommand,
    harnessNeedsAdmin,
    harnessInstallable,
    adapterNeedsAdmin,
    setupHarness,
    refresh,
    install
  }
}

export const agentDiscovery = createAgentDiscovery({
  enabled: canRunHostProcesses(),
  lookup: lookupAgents,
  install: installAgentAdapter,
  installHarness: installHarnessCompanion
})
