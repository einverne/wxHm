const TYPES = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' } as const

export type ImageExt = keyof typeof TYPES

export const contentType = (ext: ImageExt) => TYPES[ext]

/** 按文件头判断图片类型，不信任浏览器给的 MIME（避免有人传 SVG / HTML 上来）。 */
export function sniffImage(bytes: Uint8Array): ImageExt | null {
  const ascii = (from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to))
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp'
  if (ascii(0, 8) === '\x89PNG\r\n\x1a\n') return 'png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg'
  return null
}
