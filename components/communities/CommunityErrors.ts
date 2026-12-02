import { socialCopy } from "@/lib/copy-social"
import type { Lang } from "@/lib/i18n"

export function formatCommunityActionError(
  error:
    | "invalid_input"
    | "forbidden"
    | "not_found"
    | "slug_taken"
    | "rate_limited"
    | "group_member_required"
    | "max_entries_reached"
    | "user_not_found"
    | "already_member"
    | "invite_pending"
    | "migration_required"
    | "unavailable",
  lang: Lang,
  scope: "group" | "challenge",
): string {
  if (error === "migration_required") return socialCopy.feeds.migrationError[lang]
  if (error === "slug_taken") {
    return scope === "group"
      ? socialCopy.groups.slugTakenError[lang]
      : socialCopy.challenges.slugTakenError[lang]
  }
  if (error === "rate_limited") return socialCopy.groups.rateLimitError[lang]
  if (error === "group_member_required") return socialCopy.challenges.joinGroupToEnter[lang]
  if (error === "max_entries_reached") return socialCopy.challenges.maxEntriesReached[lang]
  if (error === "user_not_found") return socialCopy.groups.userNotFoundError[lang]
  if (error === "already_member") return socialCopy.groups.alreadyMemberError[lang]
  if (error === "invite_pending") return socialCopy.groups.invitePendingError[lang]
  return scope === "group"
    ? socialCopy.groups.actionError[lang]
    : socialCopy.challenges.actionError[lang]
}
