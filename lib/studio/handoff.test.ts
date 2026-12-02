import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it } from "vitest"
import { handoffDocument, handoffErrorDocument } from "@/lib/studio/bridge"
import { openStudioHandoff, resetHandoffNonces, sealStudioHandoff } from "@/lib/studio/handoff"
import { consumeHandoff, rememberHandoff, resetHandoffTickets, resolveSealedHandoff } from "@/lib/studio/handoff-store"
import { canonicalSiteOrigin, parseStudioOrigin, PRODUCTION_STUDIO_ORIGIN, studioOrigins } from "@/lib/studio/origins"
import {
  parsePublishAllowPngDownload,
  parsePublishColorUsage,
  parsePublishSlug,
  parsePublishUuid,
  pngSize,
  publishEpochAllowed,
  studioArtworkContent,
  studioProjectIdFromContent,
  studioProjectIdFromSourcePath,
} from "@/lib/studio/publish"
import { cardFromRow } from "@/features/creations/queries"

const SECRET = "test-studio-handoff-secret-32chars-min"

describe("studio handoff and publish contract", () => {
  afterEach(() => {
    delete process.env.STUDIO_HANDOFF_SECRET
    delete process.env.STUDIO_ORIGINS
    delete process.env.NEXT_PUBLIC_SITE_URL
    resetHandoffNonces()
    resetHandoffTickets()
  })

  it("opens a sealed identity once and forwards optional community context without studio project data", async () => {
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
      context: {
        challengeSlug: "dungeon-4col",
        groupSlug: "isometric-guild",
        canvasPreset: "sprite",
        palette: ["#15131C", "#FF4F00"],
        themeTag: "dungeon",
        returnTo: "/en/challenges/dungeon-4col",
      },
    })
    expect(code).toBeTruthy()
    const opened = await openStudioHandoff(code ?? "")
    expect(opened?.user.username).toBe("ada")
    expect(opened?.epoch).toBe(2)
    expect(opened?.context).toEqual({
      challengeSlug: "dungeon-4col",
      groupSlug: "isometric-guild",
      canvasPreset: "sprite",
      palette: ["#15131C", "#FF4F00"],
      themeTag: "dungeon",
      returnTo: "/en/challenges/dungeon-4col",
    })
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

  it("puts only a nonce and validated deep-link/context params in the bridge and consumes a memory ticket once", () => {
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
      process.env.NEXT_PUBLIC_SITE_URL = "http://localhost:3000"
      expect(canonicalSiteOrigin()).toBe("https://pxlb.fun")
    } finally {
      env.NODE_ENV = previousNodeEnv
    }
    const nonce = "11111111-1111-4111-8111-111111111111"
    const html = handoffDocument("http://127.0.0.1:3000", nonce)
    expect(html).toContain(`#pxlb_nonce=${nonce}`)
    expect(html).not.toMatch(/accessToken|refreshToken|pxlb_code/)
    expect(handoffDocument("http://evil.example/path", nonce)).toBeNull()

    const deepLinked = handoffDocument("http://127.0.0.1:3000", nonce, {
      projectId: "proj-abc_12345",
      remixFrom: "44444444-4444-4444-8444-444444444444",
      challengeSlug: "dungeon-4col",
      groupSlug: "isometric-guild",
      canvasPreset: "sprite",
      palette: ["#15131c", "#ff4f00"],
      themeTag: "dungeon",
      returnTo: "/en/challenges/dungeon-4col",
    })
    expect(deepLinked).toContain(`pxlb_nonce=${nonce}`)
    expect(deepLinked).toContain("project=proj-abc_12345")
    expect(deepLinked).toContain("remix_from=44444444-4444-4444-8444-444444444444")
    expect(deepLinked).toContain("challenge=dungeon-4col")
    expect(deepLinked).toContain("group=isometric-guild")
    expect(deepLinked).toContain("canvas=sprite")
    expect(deepLinked).toContain("theme=dungeon")
    expect(deepLinked).toContain("return_to=%2Fen%2Fchallenges%2Fdungeon-4col")

    const rejectedInvalid = handoffDocument("http://127.0.0.1:3000", nonce, {
      projectId: "../evil<script>",
      remixFrom: "not-a-uuid",
      challengeSlug: "../bad",
      groupSlug: "x",
      canvasPreset: "giant-bad" as never,
      palette: ["not-hex"],
      themeTag: "bad tag!",
      returnTo: "https://evil.example/phish",
    })
    expect(rejectedInvalid).not.toContain("project=")
    expect(rejectedInvalid).not.toContain("remix_from=")
    expect(rejectedInvalid).not.toContain("challenge=")
    expect(rejectedInvalid).not.toContain("group=")
    expect(rejectedInvalid).not.toContain("canvas=")
    expect(rejectedInvalid).not.toContain("palette=")
    expect(rejectedInvalid).not.toContain("theme=")
    expect(rejectedInvalid).not.toContain("return_to=")

    const errHtml = handoffErrorDocument({
      lang: "id",
      code: "handoff_not_configured",
      actionHref: "https://evil.example",
    })
    expect(errHtml).toContain("Koneksi Studio belum siap")
    expect(errHtml).toContain('href="/"')
    expect(errHtml).not.toContain("<script")

    rememberHandoff(nonce, "sealed-blob", Date.now() + 30_000)
    expect(resolveSealedHandoff(nonce, { sealed: null, durable: false })).toBe("sealed-blob")
    expect(resolveSealedHandoff(nonce, { sealed: null, durable: false })).toBeNull()
    rememberHandoff(nonce, "sealed-blob", Date.now() + 30_000)
    expect(resolveSealedHandoff(nonce, { sealed: null, durable: true })).toBeNull()
    expect(consumeHandoff(nonce)).toBe("sealed-blob")
    expect(publishEpochAllowed(2, 2)).toBe(true)
    expect(publishEpochAllowed(2, 1)).toBe(false)
  })

  it("keeps tokens out of the handoff response, withholds refreshToken from /session, and supports publish links", () => {
    const handoff = readFileSync(new URL("../../app/api/studio/handoff/route.ts", import.meta.url), "utf8")
    const session = readFileSync(new URL("../../app/api/studio/session/route.ts", import.meta.url), "utf8")
    const publish = readFileSync(new URL("../../app/api/studio/publish/route.ts", import.meta.url), "utf8")
    expect(handoff).not.toMatch(/searchParams\.set\("pxlb_code"/)
    expect(handoff).toMatch(/handoffDocument/)
    expect(handoff).toMatch(/loginHref\(lang, returnPath\)/)
    expect(handoff).toMatch(/welcomeHref\(lang, returnPath\)/)
    expect(handoff).toMatch(/isStudioOrigin\(rawOrigin\)/)
    expect(session).toMatch(/body\.nonce/)
    expect(session).not.toMatch(/pxlb_code/)
    expect(session).not.toMatch(/refreshToken:\s*payload\.refreshToken/)
    expect(session).toMatch(/sessionMode:\s*"access_token_only"/)
    expect(session).toMatch(/reauthPath:\s*"\/api\/studio\/handoff"/)
    expect(publish).toMatch(/eq\("user_id", user\.id\)/)
    expect(publish).not.toMatch(/source\.json/)
    expect(publish).toMatch(/discardDraft/)
    expect(publish).toMatch(/canonicalSiteOrigin\(\)/)
    expect(publish).toMatch(/creationTagsSchema/)
    expect(publish).toMatch(/parsePublishColorUsage/)
    expect(publish).toMatch(/parsePublishAllowPngDownload/)
    expect(publish).toMatch(/forkedFrom/)
    expect(publish).toMatch(/challengeUrl/)
    expect(publish).toMatch(/groupUrl/)
    expect(publish).toMatch(/\?v=\$\{Date\.now\(\)\}/)
  })

  it("accepts a cover PNG, validates metadata and publish helpers, and extracts Studio project ids", () => {
    const bytes = new Uint8Array(32)
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10])
    const view = new DataView(bytes.buffer)
    view.setUint32(16, 32)
    view.setUint32(20, 32)
    expect(pngSize(bytes)).toEqual({ width: 32, height: 32 })
    const content = studioArtworkContent("project-12345678", 32, 32)
    expect(content?.source_path).toBe("studio-next/project-12345678")
    expect(studioProjectIdFromSourcePath(content?.source_path)).toBe("project-12345678")
    expect(studioProjectIdFromContent(content)).toBe("project-12345678")
    expect(studioProjectIdFromSourcePath("user/id/source.json")).toBeNull()
    expect(studioProjectIdFromContent({ source_path: "studio-next/../../bad" })).toBeNull()
    expect(JSON.stringify(content)).not.toMatch(/cels|pixelBuffer|document/)
    view.setUint32(16, 4000)
    expect(pngSize(bytes)).toBeNull()

    expect(parsePublishAllowPngDownload("true")).toBe(true)
    expect(parsePublishAllowPngDownload("false")).toBe(false)
    expect(parsePublishAllowPngDownload("maybe")).toBeNull()
    expect(parsePublishColorUsage('[{"hex":"#ff4f00","count":12}]')).toEqual([{ hex: "#FF4F00", count: 12 }])
    expect(parsePublishColorUsage('[{"hex":"not-a-hex","count":12}]')).toBeNull()
    expect(parsePublishUuid("11111111-1111-4111-8111-111111111111")).toBe("11111111-1111-4111-8111-111111111111")
    expect(parsePublishUuid("invalid")).toBeNull()
    expect(parsePublishSlug("Micro-Dungeon-4c")).toBe("micro-dungeon-4c")
    expect(parsePublishSlug("x")).toBeNull()

    const studioCard = cardFromRow({
      id: "c1",
      title: "Demo",
      type: "pixel",
      status: "published",
      updated_at: "2026-12-01T00:00:00Z",
      content: { source_path: "studio-next/project-12345678" },
      profiles: { username: "ada", display_name: "Ada" },
    })
    expect(studioCard.studioProjectId).toBe("project-12345678")
  })

  it("integrates Studio navigation, Edit-in-Studio routing, remix guard, and password reset epoch revocation", () => {
    const socialNav = readFileSync(new URL("../../components/layout/SocialNav.tsx", import.meta.url), "utf8")
    const dashboard = readFileSync(new URL("../../app/[lang]/(member)/dashboard/page.tsx", import.meta.url), "utf8")
    const createEdit = readFileSync(new URL("../../app/[lang]/(member)/create/[id]/page.tsx", import.meta.url), "utf8")
    const worksRow = readFileSync(new URL("../../components/creations/WorksRow.tsx", import.meta.url), "utf8")
    const detail = readFileSync(new URL("../../app/[lang]/(public)/creation/[id]/page.tsx", import.meta.url), "utf8")
    const community = readFileSync(new URL("../../components/community/CreationCommunity.tsx", import.meta.url), "utf8")
    const authActions = readFileSync(new URL("../../features/auth/actions.ts", import.meta.url), "utf8")
    const creationActions = readFileSync(new URL("../../features/creations/actions.ts", import.meta.url), "utf8")

    expect(socialNav).toMatch(/key: "studio"/)
    expect(socialNav).toMatch(/\/api\/studio\/handoff\?lang=\$\{lang\}/)
    expect(dashboard).toMatch(/dashboard-studio-link/)
    expect(createEdit).toMatch(/studioProjectIdFromContent\(creation\.content\)/)
    expect(createEdit).toMatch(/redirect\(`\/api\/studio\/handoff\?/)
    expect(worksRow).toMatch(/studioEditHref/)
    expect(worksRow).toMatch(/studioBadgeShort/)
    expect(detail).toMatch(/studioProjectIdFromContent\(creation\.content\)/)
    expect(detail).toMatch(/studioCreatedBadge/)
    expect(community).toMatch(/studioOrigin = false/)
    expect(creationActions).toMatch(/studio_remix_unavailable/)
    const resetFn = authActions.slice(
      authActions.indexOf("export async function updatePasswordAction"),
      authActions.indexOf("export async function logoutAction"),
    )
    expect(resetFn).toMatch(/await bumpStudioEpoch\(supabase\)/)
    expect(resetFn.indexOf("bumpStudioEpoch")).toBeLessThan(resetFn.indexOf("signOut"))
  })
})
