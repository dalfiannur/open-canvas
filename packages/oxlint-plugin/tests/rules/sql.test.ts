import { describe, expect, test } from 'bun:test'

import { lint, ruleDiagnostics } from '#oxlint-plugin-tests/helpers/lint'

async function diagnostics(source: string) {
  return ruleDiagnostics(
    await lint(source, { '@opencanvas/data/no-raw-sql': 'error' }),
    '@opencanvas/data/no-raw-sql'
  )
}

describe('@opencanvas/data/no-raw-sql', () => {
  test.each(['sql`select 1`', 'sql.raw`drop table x`', 'sql<number>`count(*)`'])(
    'rejects %s',
    async (source) => {
      expect(await diagnostics(source)).toHaveLength(1)
    }
  )

  test.each(["db.selectFrom('documents').selectAll()", 'html`<p></p>`'])(
    'accepts %s',
    async (source) => {
      expect(await diagnostics(source)).toHaveLength(0)
    }
  )
})
