import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it } from "vitest"
import { handoffDocument } from "@/lib/studio/bridge"
import { openStudioHandoff, resetHandoffNonces, sealStudioHandoff } from "@/lib/studio/handoff"
import { consumeHandoff, rememberHandoff, resetHandoffTickets, resolveSealedHandoff } from "@/lib/studio/handoff-store"
import { parseStudioOrigin, PRODUCTION_STUDIO_ORIGIN, studioOrigins } from "@/lib/studio/origins"
import { pngSize, publishEpochAllowed, studioArtworkContent } from "@/lib/studio/publish"

const SECRET = "test-studio-handoff-secret-32chars-min"

describe("studio handoff and publish contract", () => {
  afterEach(() => {
    delete process.env.STUDIO_HANDOFF_SECRET
    delete process.env.STUDIO_ORIGINS
    resetHandoffNonces()
    resetHandoffTickets()
  })

  it("opens a sealed identity once and does not carry a studio project", async () => {
    process.env.STUDIO_HANDOFF_SECRET = SECRET
    const code = await sealStudioHandoff({
      v: 1,
      exp: Date.now() + 30_000,
      nonce: "11111111-1111-4111-8111-111111111111",
      user: {
        id: "11111111-1111-1111-1111-111111111111",
        username: "ada",
        displayName: "Ada",
        avatarUrl: null,
        role: "member",
      },
      accessToken: "access-token-value",
      refreshToken: "refresh-token-value",
      expiresAt: Date.now() + 3_600_000,
      epoch: 2,
    })
    expect(code).toBeTruthy()
    const opened = await openStudioHandoff(code ?? "")
    expect(opened?.user.username).toBe("ada")
    expect(opened?.epoch).toBe(2)
    expect(JSON.stringify(opened)).not.toMatch(/layers|frames|documentJson/)
    expect(await openStudioHandoff(code ?? "")).toBeNull()
  })

  it("rejects an expired seal and a seal that lives longer than the handoff window", async () => {
    process.env.STUDIO_HANDOFF_SECRET = SECRET
    const expired = await sealStudioHandoff({
      v: 1,
      exp: Date.now() - 1,
      nonce: "22222222-2222-4222-8222-222222222222",
      epoch: 0,
      user: { id: "user", username: null, displayName: null, avatarUrl: null, role: "member" },
      accessToken: "access-token-value",
      refreshToken: "refresh-token-value",
      expiresAt: 1,
    })
    expect(await openStudioHandoff(expired ?? "")).toBeNull()
    const tooLong = await sealStudioHandoff({
      v: 1,
      exp: Date.now() + 120_000,
      nonce: "33333333-3333-4333-8333-333333333333",
      epoch: 0,
      user: { id: "user", username: null, displayName: null, avatarUrl: null, role: "member" },
      accessToken: "access-token-value",
      refreshToken: "refresh-token-value",
      expiresAt: 1,
    })
    expect(await openStudioHandoff(tooLong ?? "")).toBeNull()
  })

  it("puts only a nonce in the bridge and consumes a memory ticket once", () => {
    expect(parseStudioOrigin("https://user:pass@evil.example/steal")).toBeNull()
    expect(parseStudioOrigin("http://127.0.0.1:3000/editor?next=1")).toBeNull()
    expect(parseStudioOrigin("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000")
    const env = process.env as { NODE_ENV?: string }
    const previousNodeEnv = env.NODE_ENV
    env.NODE_ENV = "production"
    try {
      process.env.STUDIO_ORIGINS = "http://127.0.0.1:3000,http://localhost:3000,https://studio.pxlb.fun"
      expect([...studioOrigins()]).toEqual([PRODUCTION_STUDIO_ORIGIN])
      delete process.env.STUDIO_ORIGINS
      expect([...studioOrigins()]).toEqual([PRODUCTION_STUDIO_ORIGIN])
    } finally {
      env.NODE_ENV = previousNodeEnv
    }
    const nonce = "11111111-1111-4111-8111-111111111111"
    const html = handoffDocument("http://127.0.0.1:3000", nonce)
    expect(html).toContain(`#pxlb_nonce=${nonce}`)
    expect(html).not.toMatch(/accessToken|refreshToken|pxlb_code/)
    expect(handoffDocument("http://evil.example/path", nonce)).toBeNull()

    rememberHandoff(nonce, "sealed-blob", Date.now() + 30_000)
    expect(resolveSealedHandoff(nonce, { sealed: null, durable: false })).toBe("sealed-blob")
    expect(resolveSealedHandoff(nonce, { sealed: null, durable: false })).toBeNull()
    rememberHandoff(nonce, "sealed-blob", Date.now() + 30_000)
    expect(resolveSealedHandoff(nonce, { sealed: null, durable: true })).toBeNull()
    expect(consumeHandoff(nonce)).toBe("sealed-blob")
    expect(publishEpochAllowed(2, 2)).toBe(true)
    expect(publishEpochAllowed(2, 1)).toBe(false)
  })

  it("keeps tokens out of the handoff response and publish source", () => {
    const handoff = readFileSync(new URL("../../app/api/studio/handoff/route.ts", import.meta.url), "utf8")
    const session = readFileSync(new URL("../../app/api/studio/session/route.ts", import.meta.url), "utf8")
    const publish = readFileSync(new URL("../../app/api/studio/publish/route.ts", import.meta.url), "utf8")
    expect(handoff).not.toMatch(/searchParams\.set\("pxlb_code"/)
    expect(handoff).toMatch(/handoffDocument/)
    expect(session).toMatch(/body\.nonce/)
    expect(session).not.toMatch(/pxlb_code/)
    expect(publish).toMatch(/eq\("user_id", user\.id\)/)
    expect(publish).not.toMatch(/source\.json/)
    expect(publish).toMatch(/discardDraft/)
  })

  it("accepts a cover PNG and records only a source reference", () => {
    const bytes = new Uint8Array(32)
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10])
    const view = new DataView(bytes.buffer)
    view.setUint32(16, 32)
    view.setUint32(20, 32)
    expect(pngSize(bytes)).toEqual({ width: 32, height: 32 })
    const content = studioArtworkContent("project-12345678", 32, 32)
    expect(content?.source_path).toBe("studio-next/project-12345678")
    expect(JSON.stringify(content)).not.toMatch(/cels|pixelBuffer|document/)
    view.setUint32(16, 4000)
    expect(pngSize(bytes)).toBeNull()
  })
})
