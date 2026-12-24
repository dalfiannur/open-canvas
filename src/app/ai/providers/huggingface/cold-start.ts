/**
 * An endpoint scaled to zero answers 502 or 503 until a replica is up, and the request itself is
 * what wakes it. Requests are sent again while it is starting; a paused or failed one is not,
 * since only resuming it would help.
 */

import { delay } from 'es-toolkit/promise'

import { MINUTE_MS, SECOND_MS } from '@open-pencil/std/timing'

import type { FetchFunction } from '@/app/http/types'

import type { EndpointRef, EndpointState, InferenceEndpointsClient } from './api'

/** A replica that has not come up by now is not going to; large models take several minutes. */
export const COLD_START_DEADLINE_MS = 10 * MINUTE_MS
const RETRY_MS = 5 * SECOND_MS

const NOT_READY_STATUSES = new Set([502, 503])
/** `running` is here because the reported state trails the replica by a moment. */
const STARTING_STATES: Partial<Record<EndpointState, true>> = {
  scaledToZero: true,
  pending: true,
  initializing: true,
  updating: true,
  running: true
}

export interface ColdStartOptions {
  client: InferenceEndpointsClient
  ref: EndpointRef
  deadlineMs?: number
  retryMs?: number
}

export function coldStartFetch(
  fetch: FetchFunction,
  { client, ref, deadlineMs = COLD_START_DEADLINE_MS, retryMs = RETRY_MS }: ColdStartOptions
): FetchFunction {
  return async (input, init) => {
    const deadline = Date.now() + deadlineMs
    for (;;) {
      const response = await fetch(input, init)
      if (!NOT_READY_STATUSES.has(response.status) || Date.now() >= deadline) return response
      // A state that cannot be read is no reason to give up on a replica that may be starting.
      const state = await client.get(ref).then(
        (endpoint) => endpoint.state,
        () => null
      )
      if (state && !STARTING_STATES[state]) return response
      await delay(retryMs, { signal: init?.signal ?? undefined })
    }
  }
}
