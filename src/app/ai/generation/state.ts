import { shallowRef } from 'vue'

/**
 * Whether the Design model's provider generates images now, which `refreshGenerators` keeps; the
 * image fill's button offers a prompt while it does and points to Settings while it does not.
 */
export const imageGenerationAvailable = shallowRef(false)
