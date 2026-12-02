import {
  PIXEL_CANVAS_AREA_MAX,
  PIXEL_CANVAS_MAX,
  PIXEL_CANVAS_MIN,
  PIXEL_PALETTE,
  PIXEL_SOURCE_ENCODING,
  PIXEL_SOURCE_VERSION_V2,
  parseColorUsage,
  type ColorUsageEntry,
} from "@/lib/pixel"
import { CREATION_CAPTION_MAX, CREATION_TITLE_MAX, PIXEL_PNG_MAX_BYTES } from "@/lib/site"

const PNG_MAGIC = [137, 80, 78, 71, 13, 10, 26, 10]
export const STUDIO_SOURCE_PREFIX = "studio-next/"
const PROJECT_ID = /^[A-Za-z0-9_-]{8,160}$/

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

export function isStudioProjectId(value: string): boolean {
  return PROJECT_ID.test(value)
}

export function studioSourcePath(projectId: string): string | null {
  if (!isStudioProjectId(projectId)) return null
  const path = `${STUDIO_SOURCE_PREFIX}${projectId}`
  return path.length <= 200 ? path : null
}

/** Extract validated Studio project ID from a stored `studio-next/{projectId}` path. */
export function studioProjectIdFromSourcePath(sourcePath: unknown): string | null {
  if (typeof sourcePath !== "string" || !sourcePath.startsWith(STUDIO_SOURCE_PREFIX)) return null
  const candidate = sourcePath.slice(STUDIO_SOURCE_PREFIX.length)
  return isStudioProjectId(candidate) ? candidate : null
}

/** Extract validated Studio project ID from a creation `content` JSON object. */
export function studioProjectIdFromContent(content: unknown): string | null {
  if (!content || typeof content !== "object") return null
  return studioProjectIdFromSourcePath((content as { source_path?: unknown }).source_path)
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

export function parsePublishColorUsage(raw: unknown): ColorUsageEntry[] | null {
  if (typeof raw !== "string" || raw.trim().length === 0 || raw.length > 16_384) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    const usage = parseColorUsage(parsed)
    if (!usage || usage.length > 256) return null
    return usage
  } catch {
    return null
  }
}

export function parsePublishAllowPngDownload(raw: unknown): boolean | null {
  if (typeof raw !== "string") return null
  const normalized = raw.trim().toLowerCase()
  if (normalized === "true" || normalized === "1") return true
  if (normalized === "false" || normalized === "0") return false
  return null
}

/** Epoch check once studio_session_epoch exists. A missing table is not a match. */
export function publishEpochAllowed(stored: number, presented: number): boolean {
  return Number.isInteger(stored) && stored >= 0 && Number.isInteger(presented) && presented === stored
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function parsePublishUuid(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim().toLowerCase()
  return UUID_RE.test(trimmed) ? trimmed : null
}

export function parsePublishSlug(raw: unknown): string | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim().toLowerCase()
  return /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(trimmed) ? trimmed : null
}

