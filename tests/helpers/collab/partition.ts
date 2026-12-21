import type { JoinCollabRoom } from '@open-pencil/collab'

/**
 * A network that can be cut: while it is, what peers send waits, and once it is mended it arrives
 * in the order it was sent, as a relay that held its messages would deliver them.
 */
export function partitionable(join: JoinCollabRoom) {
  let cut = false
  const waiting: (() => void)[] = []
  return {
    join: ((roomId) => {
      const transport = join(roomId)
      return {
        ...transport,
        makeAction(namespace) {
          const [send, receive] = transport.makeAction(namespace)
          return [
            (data, peerId) => {
              if (cut) waiting.push(() => send(data, peerId))
              else send(data, peerId)
            },
            receive
          ]
        }
      }
    }) satisfies JoinCollabRoom,
    /** Holds back everything peers send from now on. */
    cut() {
      cut = true
    },
    /** Delivers what was held back, then lets messages through again. */
    mend() {
      cut = false
      for (const deliver of waiting.splice(0)) deliver()
    },
    /** How many messages wait for the network to be mended. */
    queued: () => waiting.length
  }
}
