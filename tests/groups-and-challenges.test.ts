import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  canEditGroupDetails,
  canManageChallenge,
  canManageGroup,
  canPostInGroup,
  canSubmitToChallenge,
} from "../lib/auth/permissions"
import {
  createChallengeSchema,
  createGroupSchema,
  groupPostSchema,
  parsePaletteConstraint,
  slugifyCommunityName,
  submitChallengeEntrySchema,
} from "../lib/validations/communities"

const root = path.resolve(__dirname, "..")
const read = (file: string) => readFileSync(path.resolve(root, file), "utf8")
const exists = (file: string) => existsSync(path.resolve(root, file))

describe("Groups & Challenges migration and security posture", () => {
  const migration = read("supabase/migrations/20261201000000_groups_and_challenges.sql")

  it("creates all five tables with RLS enabled", () => {
    for (const table of [
      "groups",
      "group_members",
      "group_posts",
      "challenges",
      "challenge_entries",
    ]) {
      expect(migration).toMatch(new RegExp(`create table if not exists public\\.${table}`))
      expect(migration).toMatch(new RegExp(`alter table public\\.${table} enable row level security`))
    }
  })

  it("uses least-privilege grants and blocks anonymous writes", () => {
    expect(migration).toMatch(/revoke all on table public\.groups from anon, authenticated/)
    expect(migration).toMatch(/revoke all on table public\.group_members from anon, authenticated/)
    expect(migration).toMatch(/revoke all on table public\.group_posts from anon, authenticated/)
    expect(migration).toMatch(/revoke all on table public\.challenges from anon, authenticated/)
    expect(migration).toMatch(/revoke all on table public\.challenge_entries from anon, authenticated/)
    expect(migration).not.toMatch(/grant insert .* to anon/)
    expect(migration).not.toMatch(/grant update .* to anon/)
    expect(migration).not.toMatch(/grant delete .* to anon/)
    expect(migration).toMatch(/on_group_created_add_owner/)
    expect(migration).toMatch(/security definer/)
  })
})

describe("Groups & Challenges permissions", () => {
  it("evaluates group ownership, moderation, and posting accurately", () => {
    expect(canEditGroupDetails("u1", "u1")).toBe(true)
    expect(canEditGroupDetails("u2", "u1")).toBe(false)
    expect(canEditGroupDetails(null, "u1")).toBe(false)

    expect(canManageGroup({ sessionUserId: "u1", ownerId: "u1", memberRole: "member" })).toBe(true)
    expect(canManageGroup({ sessionUserId: "u2", ownerId: "u1", memberRole: "moderator" })).toBe(true)
    expect(canManageGroup({ sessionUserId: "u2", ownerId: "u1", memberRole: "member" })).toBe(false)

    expect(canPostInGroup({ sessionUserId: "u1", isMember: true })).toBe(true)
    expect(canPostInGroup({ sessionUserId: "u1", isMember: false })).toBe(false)
    expect(canPostInGroup({ sessionUserId: null, isMember: true })).toBe(false)
  })

  it("evaluates challenge ownership and submission eligibility accurately", () => {
    expect(canManageChallenge({ sessionUserId: "host", creatorId: "host" })).toBe(true)
    expect(canManageChallenge({ sessionUserId: "guest", creatorId: "host" })).toBe(false)

    const now = Date.UTC(2026, 11, 1, 12, 0, 0)
    const future = new Date(now + 86_400_000).toISOString()
    const past = new Date(now - 86_400_000).toISOString()

    expect(
      canSubmitToChallenge({
        sessionUserId: "u1",
        challengeStatus: "active",
        endsAt: future,
        groupId: null,
        nowMs: now,
      }),
    ).toBe(true)

    expect(
      canSubmitToChallenge({
        sessionUserId: "u1",
        challengeStatus: "ended",
        endsAt: future,
        groupId: null,
        nowMs: now,
      }),
    ).toBe(false)

    expect(
      canSubmitToChallenge({
        sessionUserId: "u1",
        challengeStatus: "active",
        endsAt: past,
        groupId: null,
        nowMs: now,
      }),
    ).toBe(false)

    expect(
      canSubmitToChallenge({
        sessionUserId: "u1",
        challengeStatus: "active",
        endsAt: future,
        groupId: "00000000-0000-0000-0000-000000000001",
        isGroupMember: false,
        nowMs: now,
      }),
    ).toBe(false)

    expect(
      canSubmitToChallenge({
        sessionUserId: "u1",
        challengeStatus: "active",
        endsAt: future,
        groupId: "00000000-0000-0000-0000-000000000001",
        isGroupMember: true,
        nowMs: now,
      }),
    ).toBe(true)
  })
})

describe("Groups & Challenges Zod schemas and helpers", () => {
  it("slugifies names cleanly and parses HEX palettes safely", () => {
    expect(slugifyCommunityName("Isometric Guild 16px!")).toBe("isometric-guild-16px")
    expect(parsePaletteConstraint("#15131c, ff4f00 nothex #15131C #2f6f5e")).toEqual([
      "#15131C",
      "#FF4F00",
      "#2F6F5E",
    ])
  })

  it("validates group, post, challenge, and entry payloads", () => {
    expect(
      createGroupSchema.safeParse({
        name: "Micro Sprite Club",
        slug: "micro-sprite-club",
        description: "Sharing 16x16 sprites.",
        visibility: "public",
      }).success,
    ).toBe(true)

    expect(createGroupSchema.safeParse({ name: "AB" }).success).toBe(false)

    expect(
      createChallengeSchema.safeParse({
        title: "4-Color Dungeon",
        slug: "4-color-dungeon",
        prompt: "Create a micro dungeon tile set using strictly four colors.",
        paletteConstraint: ["#15131C", "#FF4F00"],
        durationDays: 7,
      }).success,
    ).toBe(true)

    expect(
      groupPostSchema.safeParse({
        groupId: "00000000-0000-4000-8000-000000000001",
        body: "Working on a new palette study.",
        creationId: null,
      }).success,
    ).toBe(true)

    expect(
      submitChallengeEntrySchema.safeParse({
        challengeId: "00000000-0000-4000-8000-000000000001",
        creationId: "00000000-0000-4000-8000-000000000002",
        note: "Painted in PXLB Studio",
      }).success,
    ).toBe(true)
  })
})

describe("Groups & Challenges routes, navigation, and rewrites", () => {
  const nextConfig = read("next.config.ts")
  const sitemap = read("app/sitemap.ts")
  const siteNav = read("components/layout/SiteNav.tsx")
  const socialNav = read("components/layout/SocialNav.tsx")
  const mobileMenu = read("components/layout/MobileMenuSheet.tsx")
  const creationPage = read("app/[lang]/(public)/creation/[id]/page.tsx")

  it("registers all App Router pages and loading states", () => {
    for (const file of [
      "app/[lang]/(public)/groups/page.tsx",
      "app/[lang]/(public)/groups/loading.tsx",
      "app/[lang]/(public)/groups/[slug]/page.tsx",
      "app/[lang]/(public)/groups/[slug]/loading.tsx",
      "app/[lang]/(public)/challenges/page.tsx",
      "app/[lang]/(public)/challenges/loading.tsx",
      "app/[lang]/(public)/challenges/[slug]/page.tsx",
      "app/[lang]/(public)/challenges/[slug]/loading.tsx",
      "app/[lang]/(public)/challenge/page.tsx",
    ]) {
      expect(exists(file), file).toBe(true)
    }
  })

  it("wires rewrites, sitemap, navigation surfaces, and creation links", () => {
    expect(nextConfig).toMatch(/"\/groups"/)
    expect(nextConfig).toMatch(/"\/challenges"/)
    expect(nextConfig).toMatch(/\/groups\/:slug/)
    expect(nextConfig).toMatch(/\/challenges\/:slug/)
    expect(sitemap).toMatch(/"\/groups"/)
    expect(sitemap).toMatch(/"\/challenges"/)
    expect(siteNav).toMatch(/href\(lang, "\/groups"\)/)
    expect(siteNav).toMatch(/href\(lang, "\/challenges"\)/)
    expect(socialNav).toMatch(/href\(lang, "\/groups"\)/)
    expect(socialNav).toMatch(/href\(lang, "\/challenges"\)/)
    expect(mobileMenu).toMatch(/href\(lang, "\/groups"\)/)
    expect(mobileMenu).toMatch(/href\(lang, "\/challenges"\)/)
    expect(creationPage).toMatch(/getCreationCommunityLinks/)
  })
})
