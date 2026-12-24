import type { AspectRatio } from '@open-pencil/core/tools'

/** About a megapixel each, in sizes the common diffusion models are trained on. */
export const DIFFUSION_SIZES: Partial<Record<AspectRatio, readonly [number, number]>> = {
  '1:1': [1024, 1024],
  '3:2': [1216, 832],
  '2:3': [832, 1216],
  '4:3': [1152, 896],
  '3:4': [896, 1152],
  '16:9': [1344, 768],
  '9:16': [768, 1344]
}
