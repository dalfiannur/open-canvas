import { writeReferences } from '#authoring-reference/artifacts'

import { resolveWorkspaceRoot } from '@opencanvas/package-artifacts-tools'

await writeReferences(await resolveWorkspaceRoot(process.cwd()))
