import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import {
  canEditGroupPost,
  canInviteToGroup,
  canManageGroupMemberRole,
  canModerateCreationComment,
  canRemoveGroupMember,
  challengeMatchesCanvasPreset,
} from "../lib/auth/permissions"
import {
  inviteGroupMemberSchema,
  removeGroupMemberSchema,
  respondGroupInviteSchema,
  updateChallengeSchema,
  updateGroupMemberRoleSchema,
  updateGroupPostSchema,
} from "../lib/validations/communities"

const root = path.resolve(__dirname, "..")
const read = (file: string) => readFileSync(path.resolve(root, file), "utf8")
const exists = (file: string) => existsSync(path.resolve(root, file))

describe("Ecosystem Overhaul SQL migration security & RPCs", () => {
  const migration = read("supabase/migrations/20261202000000_ecosystem_overhaul.sql")

  it("defines secure RPCs and group_invites table with RLS and least privilege", () => {
    expect(migration).toMatch(/create table if not exists public\.group_invites/)
    expect(migration).toMatch(/alter table public\.group_invites enable row level security/)
    expect(migration).toMatch(/revoke all on table public\.group_invites from anon, authenticated/)
    expect(migration).not.toMatch(/grant insert .* to anon/)
    expect(migration).not.toMatch(/grant update .* to anon/)
    expect(migration).not.toMatch(/grant delete .* to anon/)

    for (const rpc of [
      "get_profile_follow_stats",
      "list_profile_follows",
      "owner_set_comment_status",
      "has_pending_group_invite",
      "respond_group_invite",
      "list_group_stats",
      "list_challenge_stats",
    ]) {
      expect(migration).toMatch(new RegExp(`function public\\.${rpc}`))
    }
    expect(migration).toMatch(/security definer/)
    expect(migration).toMatch(/add column if not exists updated_at/)
  })
})

describe("Ecosystem Overhaul permissions & preset matching", () => {
  it("enforces creation-owner comment moderation without self-moderation", () => {
    expect(
      canModerateCreationComment({
        sessionUserId: "owner1",
        creationOwnerId: "owner1",
        commentAuthorId: "commenter",
      }),
    ).toBe(true)
    expect(
      canModerateCreationComment({
        sessionUserId: "owner1",
        creationOwnerId: "owner1",
        commentAuthorId: "owner1",
      }),
    ).toBe(false)
    expect(
      canModerateCreationComment({
        sessionUserId: "stranger",
        creationOwnerId: "owner1",
        commentAuthorId: "commenter",
      }),
    ).toBe(false)
    expect(
      canModerateCreationComment({
        sessionUserId: "admin1",
        creationOwnerId: "owner1",
        commentAuthorId: "owner1",
        isAdmin: true,
      }),
    ).toBe(true)
  })

  it("enforces group post editing, group invites, role management, and member removal", () => {
    expect(canEditGroupPost({ sessionUserId: "u1", authorId: "u1", isMember: true })).toBe(true)
    expect(canEditGroupPost({ sessionUserId: "u1", authorId: "u1", isMember: false })).toBe(false)
    expect(canEditGroupPost({ sessionUserId: "u2", authorId: "u1", isMember: true })).toBe(false)

    expect(canInviteToGroup({ sessionUserId: "owner", ownerId: "owner", memberRole: "owner" })).toBe(true)
    expect(canInviteToGroup({ sessionUserId: "mod", ownerId: "owner", memberRole: "moderator" })).toBe(true)
    expect(canInviteToGroup({ sessionUserId: "mem", ownerId: "owner", memberRole: "member" })).toBe(false)

    expect(
      canManageGroupMemberRole({ sessionUserId: "owner", ownerId: "owner", targetUserId: "mem" }),
    ).toBe(true)
    expect(
      canManageGroupMemberRole({ sessionUserId: "owner", ownerId: "owner", targetUserId: "owner" }),
    ).toBe(false)
    expect(
      canManageGroupMemberRole({ sessionUserId: "mod", ownerId: "owner", targetUserId: "mem" }),
    ).toBe(false)

    expect(
      canRemoveGroupMember({ sessionUserId: "owner", ownerId: "owner", targetUserId: "mem" }),
    ).toBe(true)
    expect(
      canRemoveGroupMember({ sessionUserId: "owner", ownerId: "owner", targetUserId: "owner" }),
    ).toBe(false)
  })

  it("checks challenge canvas preset alignment safely", () => {
    expect(challengeMatchesCanvasPreset(null, "icon")).toBe(true)
    expect(challengeMatchesCanvasPreset("sprite", "sprite")).toBe(true)
    expect(challengeMatchesCanvasPreset("sprite", "icon")).toBe(false)
  })
})

describe("Ecosystem Overhaul Zod validations", () => {
  const validUuid = "11111111-1111-4111-8111-111111111111"

  it("validates post edits, invites, role changes, member removals, and challenge edits", () => {
    expect(
      updateGroupPostSchema.safeParse({ postId: validUuid, body: "Updated process note." }).success,
    ).toBe(true)
    expect(updateGroupPostSchema.safeParse({ postId: validUuid, body: "   " }).success).toBe(false)

    expect(
      inviteGroupMemberSchema.safeParse({ groupId: validUuid, username: "@Pixel_Artist" }).data
        ?.username,
    ).toBe("pixel_artist")
    expect(
      respondGroupInviteSchema.safeParse({ inviteId: validUuid, decision: "accepted" }).success,
    ).toBe(true)
    expect(
      respondGroupInviteSchema.safeParse({ inviteId: validUuid, decision: "revoked" }).success,
    ).toBe(false)

    expect(
      updateGroupMemberRoleSchema.safeParse({
        groupId: validUuid,
        targetUserId: validUuid,
        role: "moderator",
      }).success,
    ).toBe(true)
    expect(
      removeGroupMemberSchema.safeParse({ groupId: validUuid, targetUserId: validUuid }).success,
    ).toBe(true)

    expect(
      updateChallengeSchema.safeParse({
        challengeId: validUuid,
        title: "Updated 4-Color Dungeon",
        prompt: "Paint a dungeon room tile with strictly four colors.",
        extendDays: 7,
      }).success,
    ).toBe(true)
  })
})

describe("Ecosystem Overhaul feature & UI wiring", () => {
  it("connects profile follow counts/dialog, owner comment moderation, unified activity, home challenges, and /create context", () => {
    expect(exists("components/community/ProfileFollowDialog.tsx")).toBe(true)

    const profilePage = read("app/[lang]/(public)/u/[username]/page.tsx")
    expect(profilePage).toMatch(/getProfileFollowStats/)
    expect(profilePage).toMatch(/ProfileFollowDialog/)

    const creationCommunity = read("components/community/CreationCommunity.tsx")
    const creationPage = read("app/[lang]/(public)/creation/[id]/page.tsx")
    const communityActions = read("features/community/actions.ts")
    expect(creationPage).toMatch(/creationOwnerId/)
    expect(creationCommunity).toMatch(/moderateCreationCommentAction/)
    expect(communityActions).toMatch(/owner_set_comment_status/)

    const activity = read("features/community/activity.ts")
    const activityPage = read("app/[lang]/(member)/activity/page.tsx")
    expect(activity).toMatch(/challenge_entry/)
    expect(activity).toMatch(/group_post/)
    expect(activity).toMatch(/group_invite/)
    expect(activityPage).toMatch(/targetPath/)

    const homePage = read("app/[lang]/(public)/home/page.tsx")
    const homeSidebar = read("components/home/HomeExploreSidebar.tsx")
    expect(homePage).toMatch(/listChallenges/)
    expect(homeSidebar).toMatch(/activeChallenges/)

    const createPage = read("app/[lang]/(member)/create/page.tsx")
    const createDetail = read("app/[lang]/(member)/create/[id]/page.tsx")
    const pixelNewForm = read("components/creations/PixelNewForm.tsx")
    const playgroundForm = read("components/creations/PlaygroundForm.tsx")
    expect(createPage).toMatch(/getChallengeBySlug/)
    expect(createPage).toMatch(/getGroupBySlug/)
    expect(pixelNewForm).toMatch(/challengeContext/)
    expect(createDetail).toMatch(/challengeContext/)
    expect(playgroundForm).toMatch(/submitChallengeEntryAction/)
    expect(playgroundForm).toMatch(/createGroupPostAction/)
  })
})
