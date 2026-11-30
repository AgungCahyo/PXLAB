import { PIXEL_CANVAS_AREA_MAX, PIXEL_CANVAS_MAX, PIXEL_CANVAS_MIN, PIXEL_PALETTE, PIXEL_SOURCE_ENCODING, PIXEL_SOURCE_VERSION_V2 } from "@/lib/pixel"
import { CREATION_CAPTION_MAX, CREATION_TITLE_MAX, PIXEL_PNG_MAX_BYTES } from "@/lib/site"

const PNG_MAGIC = [137, 80, 78, 71, 13, 10, 26, 10]

export function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < 24 || bytes.length > PIXEL_PNG_MAX_BYTES) return false
  return PNG_MAGIC.every((byte, index) => bytes[index] === byte)
}

export function pngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (!isPng(bytes)) return null
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const width = view.getUint32(16)
  const height = view.getUint32(20)
  if (
    width < PIXEL_CANVAS_MIN ||
    height < PIXEL_CANVAS_MIN ||
    width > PIXEL_CANVAS_MAX ||
    height > PIXEL_CANVAS_MAX ||
    width * height > PIXEL_CANVAS_AREA_MAX
  ) {
    return null
  }
  return { width, height }
}

const PROJECT_ID = /^[A-Za-z0-9_-]{8,160}$/

export function studioSourcePath(projectId: string): string | null {
  if (!PROJECT_ID.test(projectId)) return null
  const path = `studio-next/${projectId}`
  return path.length <= 200 ? path : null
}

/** Public artwork header. It points at the cover, not the editable Studio project. */
export function studioArtworkContent(projectId: string, width: number, height: number) {
  const sourcePath = studioSourcePath(projectId)
  if (!sourcePath) return null
  return {
    version: PIXEL_SOURCE_VERSION_V2,
    width,
    height,
    palette: [...PIXEL_PALETTE],
    encoding: PIXEL_SOURCE_ENCODING,
    source_path: sourcePath,
  }
}

export function publishText(value: string, max: number): string | null {
  const text = value.trim()
  if (text.length < 1 || text.length > max) return null
  return text
}

export function publishTitle(value: string): string | null {
  return publishText(value, CREATION_TITLE_MAX)
}

export function publishCaption(value: string): string | null {
  const text = value.trim()
  if (text.length > CREATION_CAPTION_MAX) return null
  return text
}

/** Epoch check once studio_session_epoch exists. A missing table is not a match. */
export function publishEpochAllowed(stored: number, presented: number): boolean {
  return Number.isInteger(stored) && stored >= 0 && Number.isInteger(presented) && presented === stored
}
