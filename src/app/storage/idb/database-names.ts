import { mapValues } from 'es-toolkit'

import { keptDatabases, OLD_DATABASES } from '@/app/storage/renamed/storage'

import { DATABASES, type DatabaseID } from './names'

const kept = keptDatabases()

/**
 * The name each database is opened by. One whose data could not be moved from its name before the
 * app was renamed is still opened there, so nothing in it goes missing.
 */
export const APP_DATABASE_NAMES: Readonly<Record<DatabaseID, string>> = mapValues(
  DATABASES,
  (name, id) => (id in OLD_DATABASES && kept.includes(id) ? OLD_DATABASES[id] : name) ?? name
)
