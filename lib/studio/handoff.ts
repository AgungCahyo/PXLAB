import { isHandoffNonce } from "@/lib/studio/bridge"
import { handoffSecret } from "@/lib/studio/origins"

const usedNonces = new Set<string>()

export type StudioIdentity = {
  id: string
  username: string | null
  displayName: string | null
  avatarUrl: string | null
  role: "member" | "admin"
}

export type StudioHandoffContext = {
  challengeSlug?: string | null
  groupSlug?: string | null
  canvasPreset?: string | null
  palette?: string[] | null
  themeTag?: string | null
  returnTo?: string | null
}

export type StudioHandoffPayload = {
  v: 1
  exp: number
  nonce: string
  user: StudioIdentity
  accessToken: string
  refreshToken?: string
  expiresAt: number
  epoch: number
  context?: StudioHandoffContext | null
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let text = ""
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
}

function copyBytes(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength)
  new Uint8Array(copy).set(bytes)
  return copy
}

function base64UrlToBytes(value: string): ArrayBuffer {
  const padded = value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (value.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i)
  return copyBytes(out)
}

async function aesKey(secret: string): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))
  return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"])
}

export function resetHandoffNonces() {
  usedNonces.clear()
}

export async function sealStudioHandoff(payload: StudioHandoffPayload): Promise<string | null> {
  const secret = handoffSecret()
  if (!secret) return null
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await aesKey(secret)
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: copyBytes(iv) },
      key,
      copyBytes(new TextEncoder().encode(JSON.stringify(payload))),
    ),
  )
  return `${bytesToBase64Url(iv)}.${bytesToBase64Url(cipher)}`
}

export async function openStudioHandoff(code: string): Promise<StudioHandoffPayload | null> {
  const secret = handoffSecret()
  if (!secret) return null
  const [ivPart, cipherPart] = code.split(".")
  if (!ivPart || !cipherPart) return null
  try {
    const key = await aesKey(secret)
    const iv = base64UrlToBytes(ivPart)
    const cipher = base64UrlToBytes(cipherPart)
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, cipher)
    const payload = JSON.parse(new TextDecoder().decode(plain)) as StudioHandoffPayload
    if (payload.v !== 1 || typeof payload.nonce !== "string" || !isHandoffNonce(payload.nonce)) return null
    if (typeof payload.exp !== "number" || payload.exp < Date.now() || payload.exp > Date.now() + 90_000) return null
    if (typeof payload.epoch !== "number" || payload.epoch < 0 || !Number.isInteger(payload.epoch)) return null
    if (!payload.user || typeof payload.user.id !== "string" || payload.user.id.length < 1) return null
    if (payload.user.role !== "member" && payload.user.role !== "admin") return null
    if (typeof payload.accessToken !== "string" || payload.accessToken.length < 1) return null
    if (payload.refreshToken !== undefined && typeof payload.refreshToken !== "string") return null
    if (typeof payload.expiresAt !== "number") return null
    if (usedNonces.has(payload.nonce)) return null
    usedNonces.add(payload.nonce)
    return payload
  } catch {
    return null
  }
}
