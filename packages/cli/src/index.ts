#!/usr/bin/env bun
import { defineCommand, runMain } from 'citty'

import { COMMANDS } from './commands'
import { reportingFailures } from './failures'

const { version } = await import('../package.json')

const main = defineCommand({
  meta: {
    name: 'opencanvas',
    description:
      'Open Canvas CLI — inspect, export, and lint design documents, and drive the running app',
    version
  },
  subCommands: COMMANDS
})

void runMain(reportingFailures(main))
