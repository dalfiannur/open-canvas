import { startHeadless } from './headless'

const command = process.argv.slice(2)
if (command.length === 0) {
  console.error('usage: bun tools/dev/native-headless/src/index.ts <command> [args...]')
  process.exit(2)
}

const session = await startHeadless()
try {
  const child = Bun.spawn(command, { env: session.env, stdio: ['inherit', 'inherit', 'inherit'] })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => child.kill(signal))
  process.exitCode = await child.exited
} finally {
  await session.stop()
}
