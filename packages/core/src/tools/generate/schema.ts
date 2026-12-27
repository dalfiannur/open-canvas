import * as v from 'valibot'

import { MAX_GENERATION_PROMPT_LENGTH } from './providers'

/** The prompt a generation tool sends to the provider; `what` opens its description. */
export function promptSchema(what: string) {
  return v.pipe(
    v.string(),
    v.regex(/\S/, 'The prompt is empty'),
    v.maxLength(MAX_GENERATION_PROMPT_LENGTH),
    v.description(`${what}, up to ${MAX_GENERATION_PROMPT_LENGTH} characters`)
  )
}
