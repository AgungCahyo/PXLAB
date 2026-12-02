import { z } from "zod"
import {
  CHALLENGE_ENTRY_NOTE_MAX,
  CHALLENGE_PALETTE_MAX,
  CHALLENGE_PROMPT_MAX,
  CHALLENGE_PROMPT_MIN,
  CHALLENGE_SLUG_MAX,
  CHALLENGE_SLUG_MIN,
  CHALLENGE_TITLE_MAX,
  CHALLENGE_TITLE_MIN,
  CREATION_CATEGORIES,
  GROUP_DESC_MAX,
  GROUP_NAME_MAX,
  GROUP_NAME_MIN,
  GROUP_POST_BODY_MAX,
  GROUP_RULES_MAX,
  GROUP_SLUG_MAX,
  GROUP_SLUG_MIN,
  GROUP_VISIBILITIES,
} from "@/lib/site"
import { creationIdSchema } from "@/lib/validations/creation"

const SLUG_REGEX = /^[a-z0-9][a-z0-9-]*[a-z0-9]$/
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/

export const GROUP_ACCENTS = [
  "#ff4f00",
  "#2f6f5e",
  "#c45c26",
  "#15131c",
  "#7a2fc0",
  "#2a5c8a",
] as const

export function slugifyCommunityName(input: string, maxLen = GROUP_SLUG_MAX): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/g, "")
  return cleaned
}

export const groupIdSchema = z.string().uuid()
export const challengeIdSchema = z.string().uuid()
export const groupPostIdSchema = z.string().uuid()
export const challengeEntryIdSchema = z.string().uuid()

export const groupSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(GROUP_SLUG_MIN)
  .max(GROUP_SLUG_MAX)
  .regex(SLUG_REGEX)

export const challengeSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(CHALLENGE_SLUG_MIN)
  .max(CHALLENGE_SLUG_MAX)
  .regex(SLUG_REGEX)

export const createGroupSchema = z.object({
  name: z.string().trim().min(GROUP_NAME_MIN).max(GROUP_NAME_MAX),
  slug: groupSlugSchema.optional(),
  description: z.string().trim().max(GROUP_DESC_MAX).default(""),
  rules: z.string().trim().max(GROUP_RULES_MAX).default(""),
  focusCategory: z
    .enum(CREATION_CATEGORIES)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  accentColor: z.string().trim().regex(HEX_COLOR_REGEX).default("#ff4f00"),
  visibility: z.enum(GROUP_VISIBILITIES).default("public"),
})

export const updateGroupSchema = z.object({
  groupId: groupIdSchema,
  name: z.string().trim().min(GROUP_NAME_MIN).max(GROUP_NAME_MAX),
  description: z.string().trim().max(GROUP_DESC_MAX).default(""),
  rules: z.string().trim().max(GROUP_RULES_MAX).default(""),
  focusCategory: z
    .enum(CREATION_CATEGORIES)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  accentColor: z.string().trim().regex(HEX_COLOR_REGEX).default("#ff4f00"),
  visibility: z.enum(GROUP_VISIBILITIES).default("public"),
})

export const groupPostSchema = z.object({
  groupId: groupIdSchema,
  body: z.string().trim().min(1).max(GROUP_POST_BODY_MAX),
  creationId: creationIdSchema.nullable().optional().transform((v) => v ?? null),
})

export function parsePaletteConstraint(raw: string): string[] {
  if (!raw.trim()) return []
  const tokens = raw
    .split(/[\s,;]+/)
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean)
    .map((item) => (item.startsWith("#") ? item : `#${item}`))
    .filter((item) => HEX_COLOR_REGEX.test(item))
  return [...new Set(tokens)].slice(0, CHALLENGE_PALETTE_MAX)
}

export const createChallengeSchema = z.object({
  title: z.string().trim().min(CHALLENGE_TITLE_MIN).max(CHALLENGE_TITLE_MAX),
  slug: challengeSlugSchema.optional(),
  prompt: z.string().trim().min(CHALLENGE_PROMPT_MIN).max(CHALLENGE_PROMPT_MAX),
  themeTag: z
    .string()
    .trim()
    .optional()
    .transform((v) => {
      if (!v) return null
      const cleaned = v
        .toLowerCase()
        .replace(/^#+/, "")
        .replace(/[^a-z0-9_-]/g, "")
        .slice(0, 24)
      return cleaned.length >= 2 ? cleaned : null
    }),
  canvasPreset: z
    .enum(CREATION_CATEGORIES)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  paletteConstraint: z.array(z.string().regex(HEX_COLOR_REGEX)).max(CHALLENGE_PALETTE_MAX).default([]),
  groupId: groupIdSchema.nullable().optional().transform((v) => v ?? null),
  durationDays: z.coerce.number().int().min(1).max(90).default(7),
})

export const submitChallengeEntrySchema = z.object({
  challengeId: challengeIdSchema,
  creationId: creationIdSchema,
  note: z
    .string()
    .trim()
    .max(CHALLENGE_ENTRY_NOTE_MAX)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
})

export const updateGroupPostSchema = z.object({
  postId: groupPostIdSchema,
  body: z.string().trim().min(1).max(GROUP_POST_BODY_MAX),
})

export const groupInviteIdSchema = z.string().uuid()

export const inviteGroupMemberSchema = z.object({
  groupId: groupIdSchema,
  username: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => v.replace(/^@+/, ""))
    .pipe(z.string().regex(/^[a-z0-9_]{3,20}$/)),
})

export const respondGroupInviteSchema = z.object({
  inviteId: groupInviteIdSchema,
  decision: z.enum(["accepted", "declined"]),
})

export const updateGroupMemberRoleSchema = z.object({
  groupId: groupIdSchema,
  targetUserId: z.string().uuid(),
  role: z.enum(["member", "moderator"]),
})

export const removeGroupMemberSchema = z.object({
  groupId: groupIdSchema,
  targetUserId: z.string().uuid(),
})

export const updateChallengeSchema = z.object({
  challengeId: challengeIdSchema,
  title: z.string().trim().min(CHALLENGE_TITLE_MIN).max(CHALLENGE_TITLE_MAX),
  prompt: z.string().trim().min(CHALLENGE_PROMPT_MIN).max(CHALLENGE_PROMPT_MAX),
  themeTag: z
    .string()
    .trim()
    .optional()
    .transform((v) => {
      if (!v) return null
      const cleaned = v
        .toLowerCase()
        .replace(/^#+/, "")
        .replace(/[^a-z0-9_-]/g, "")
        .slice(0, 24)
      return cleaned.length >= 2 ? cleaned : null
    }),
  canvasPreset: z
    .enum(CREATION_CATEGORIES)
    .nullable()
    .optional()
    .transform((v) => v ?? null),
  paletteConstraint: z.array(z.string().regex(HEX_COLOR_REGEX)).max(CHALLENGE_PALETTE_MAX).default([]),
  extendDays: z.coerce.number().int().min(0).max(60).optional(),
})

