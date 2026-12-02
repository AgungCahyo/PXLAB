export function canEditProfile(sessionUserId: string, profileId: string) {
  return sessionUserId === profileId
}

export function canMutateCreation(sessionUserId: string, ownerId: string) {
  return sessionUserId === ownerId
}

export function canMutateSpaceElement(sessionUserId: string, ownerId: string) {
  return sessionUserId === ownerId
}

export function canViewSpaceElement(args: {
  sessionUserId: string | null
  ownerId: string
  status: "active" | "hidden"
  isAdmin: boolean
}) {
  if (args.status === "active") return true
  if (args.isAdmin) return true
  if (args.sessionUserId && args.sessionUserId === args.ownerId) return true
  return false
}

export function canViewCreation(args: {
  sessionUserId: string | null
  ownerId: string
  status: "draft" | "published" | "hidden"
  isAdmin: boolean
}) {
  if (args.status === "published") return true
  if (args.isAdmin) return true
  if (args.sessionUserId && args.sessionUserId === args.ownerId) return true
  return false
}

export function isAdminRole(role: string | null | undefined) {
  return role === "admin"
}

export function canAccessAdmin(isAdmin: boolean) {
  return isAdmin
}

export function canDeleteComment(sessionUserId: string, ownerId: string) {
  return sessionUserId === ownerId
}

export function canEditComment(sessionUserId: string, ownerId: string) {
  return sessionUserId === ownerId
}

export function canViewComment(args: {
  commentStatus: "published" | "hidden"
  creationStatus: "draft" | "published" | "hidden"
  isAdmin: boolean
}) {
  if (args.isAdmin) return true
  return args.commentStatus === "published" && args.creationStatus === "published"
}

export function canReactToCreation(args: {
  sessionUserId: string | null
  creationStatus: "draft" | "published" | "hidden"
}) {
  return Boolean(args.sessionUserId) && args.creationStatus === "published"
}

export function canCommentOnCreation(args: {
  sessionUserId: string | null
  creationStatus: "draft" | "published" | "hidden"
}) {
  return Boolean(args.sessionUserId) && args.creationStatus === "published"
}

export function canReportTarget(args: {
  sessionUserId: string | null
  targetVisible: boolean
}) {
  return Boolean(args.sessionUserId) && args.targetVisible
}

export function canForkCreation(args: {
  sessionUserId: string | null
  creationStatus: "draft" | "published" | "hidden"
}) {
  return Boolean(args.sessionUserId) && args.creationStatus === "published"
}

/** Official PNG download (PXLB facility). Independent of fork and of display/cover access. */
export function canDownloadCreationPng(args: {
  viewerId: string | null
  ownerId: string
  status: "draft" | "published" | "hidden"
  allowPngDownload: boolean
}) {
  if (args.viewerId && args.viewerId === args.ownerId) return true
  return args.status === "published" && args.allowPngDownload
}

export function canManageGroup(args: {
  sessionUserId: string | null
  ownerId: string
  memberRole?: "owner" | "moderator" | "member" | null
}) {
  if (!args.sessionUserId) return false
  if (args.sessionUserId === args.ownerId) return true
  return args.memberRole === "owner" || args.memberRole === "moderator"
}

export function canEditGroupDetails(sessionUserId: string | null, ownerId: string) {
  return Boolean(sessionUserId) && sessionUserId === ownerId
}

export function canPostInGroup(args: {
  sessionUserId: string | null
  isMember: boolean
}) {
  return Boolean(args.sessionUserId) && args.isMember
}

export function canManageChallenge(args: {
  sessionUserId: string | null
  creatorId: string
}) {
  return Boolean(args.sessionUserId) && args.sessionUserId === args.creatorId
}

export function canSubmitToChallenge(args: {
  sessionUserId: string | null
  challengeStatus: "draft" | "active" | "ended"
  endsAt: string
  startsAt?: string
  groupId: string | null
  isGroupMember?: boolean
  nowMs?: number
}) {
  if (!args.sessionUserId) return false
  if (args.challengeStatus !== "active") return false
  const now = args.nowMs ?? Date.now()
  if (args.startsAt && new Date(args.startsAt).getTime() > now) return false
  if (new Date(args.endsAt).getTime() < now) return false
  if (args.groupId && !args.isGroupMember) return false
  return true
}

export function canModerateCreationComment(args: {
  sessionUserId: string | null
  creationOwnerId: string
  commentAuthorId: string
  isAdmin?: boolean
}) {
  if (!args.sessionUserId) return false
  if (args.isAdmin) return true
  if (args.sessionUserId === args.creationOwnerId && args.commentAuthorId !== args.sessionUserId) {
    return true
  }
  return false
}

export function canEditGroupPost(args: {
  sessionUserId: string | null
  authorId: string
  isMember: boolean
}) {
  return Boolean(args.sessionUserId) && args.isMember && args.sessionUserId === args.authorId
}

export function canInviteToGroup(args: {
  sessionUserId: string | null
  ownerId: string
  memberRole?: "owner" | "moderator" | "member" | null
}) {
  return canManageGroup(args)
}

export function canManageGroupMemberRole(args: {
  sessionUserId: string | null
  ownerId: string
  targetUserId: string
}) {
  return Boolean(args.sessionUserId) && args.sessionUserId === args.ownerId && args.targetUserId !== args.ownerId
}

export function canRemoveGroupMember(args: {
  sessionUserId: string | null
  ownerId: string
  targetUserId: string
}) {
  return Boolean(args.sessionUserId) && args.sessionUserId === args.ownerId && args.targetUserId !== args.ownerId
}

export function challengeMatchesCanvasPreset(
  challengePreset: string | null | undefined,
  creationCategory: string | null | undefined,
): boolean {
  if (!challengePreset) return true
  return creationCategory === challengePreset
}


