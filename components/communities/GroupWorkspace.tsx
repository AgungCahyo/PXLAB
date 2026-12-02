"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useActionState, useEffect, useState } from "react"
import { Mail, Shield, ShieldOff, UserMinus, UserPlus } from "lucide-react"
import { Brush, Pencil, Plus, Trash, Trophy, Users } from "pixelarticons/react"
import { CreateChallengeDialog } from "@/components/communities/CreateChallengeDialog"
import { CreateGroupDialog } from "@/components/communities/CreateGroupDialog"
import { formatCommunityActionError } from "@/components/communities/CommunityErrors"
import { PixelArt } from "@/components/creations/PixelArt"
import { ProfileAvatar } from "@/components/profiles/ProfileAvatar"
import { SocialEmptyState } from "@/components/social/SocialEmptyState"
import { socialButtonClass } from "@/components/social/socialButton"
import { Alert } from "@/components/ui/Alert"
import { BackLink } from "@/components/ui/BackLink"
import {
  createGroupPostAction,
  deleteGroupAction,
  deleteGroupPostAction,
  inviteGroupMemberAction,
  joinGroupAction,
  leaveGroupAction,
  loadMoreGroupPostsAction,
  removeGroupMemberAction,
  respondGroupInviteAction,
  revokeGroupInviteAction,
  updateGroupMemberRoleAction,
  updateGroupPostAction,
  type CommunityModuleActionState,
} from "@/features/communities/actions"
import type {
  ChallengeSummary,
  GroupInviteItem,
  GroupMemberItem,
  GroupPostItem,
  GroupSummary,
} from "@/features/communities/queries"
import { creationCategoryLabels } from "@/lib/copy"
import { socialCopy } from "@/lib/copy-social"
import { formatDayMonthYear } from "@/lib/format"
import { href, type Lang } from "@/lib/i18n"
import { loginHref } from "@/lib/paths"
import { GROUP_POST_BODY_MAX, type CreationCategory } from "@/lib/site"
import { cn } from "@/lib/utils"

type EligibleWork = {
  id: string
  title: string
  coverUrl: string
  category: CreationCategory | null
}

type Props = {
  lang: Lang
  group: GroupSummary
  members: GroupMemberItem[]
  posts: GroupPostItem[]
  hasMorePosts?: boolean
  challenges: ChallengeSummary[]
  pendingInvites?: GroupInviteItem[]
  viewerPendingInvite?: GroupInviteItem | null
  viewerId: string | null
  eligibleWorks: EligibleWork[]
}

function isPostEdited(createdAt: string, updatedAt: string | null): boolean {
  if (!updatedAt) return false
  const c = Date.parse(createdAt)
  const u = Date.parse(updatedAt)
  return Number.isFinite(c) && Number.isFinite(u) && u - c > 1000
}

export function GroupWorkspace({
  lang,
  group,
  members,
  posts,
  hasMorePosts = false,
  challenges,
  pendingInvites = [],
  viewerPendingInvite = null,
  viewerId,
  eligibleWorks,
}: Props) {
  const router = useRouter()
  const t = socialCopy.groups
  const tc = socialCopy.challenges

  const [activeTab, setActiveTab] = useState<"feed" | "challenges" | "members">("feed")
  const [editOpen, setEditOpen] = useState(false)
  const [hostChallengeOpen, setHostChallengeOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [postBody, setPostBody] = useState("")
  const [attachedCreationId, setAttachedCreationId] = useState("")
  const [editingPostId, setEditingPostId] = useState<string | null>(null)
  const [editingPostBody, setEditingPostBody] = useState("")
  const [confirmRemoveUserId, setConfirmRemoveUserId] = useState<string | null>(null)
  const [inviteUsername, setInviteUsername] = useState("")

  const [postsList, setPostsList] = useState<GroupPostItem[]>(posts)
  const [morePostsAvailable, setMorePostsAvailable] = useState(hasMorePosts)
  const [loadingMore, setLoadingMore] = useState(false)

  useEffect(() => {
    setPostsList(posts)
    setMorePostsAvailable(hasMorePosts)
  }, [posts, hasMorePosts])

  const isOwner = Boolean(viewerId && viewerId === group.ownerId)
  const isManager =
    isOwner || group.viewerRole === "owner" || group.viewerRole === "moderator"
  const isMember = Boolean(group.viewerRole)

  const [joinState, joinAction, joinPending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(joinGroupAction, null)
  const [leaveState, leaveAction, leavePending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(leaveGroupAction, null)
  const [deleteState, deleteAction, deletePending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(deleteGroupAction, null)
  const [postState, postAction, postPending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(async (prev, formData) => {
    const result = await createGroupPostAction(prev, formData)
    if (result && "ok" in result && result.ok) {
      setPostBody("")
      setAttachedCreationId("")
      router.refresh()
    }
    return result
  }, null)
  const [delPostState, delPostAction, delPostPending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(deleteGroupPostAction, null)
  const [editPostState, editPostAction, editPostPending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(async (prev, formData) => {
    const result = await updateGroupPostAction(prev, formData)
    if (result && "ok" in result && result.ok) {
      setEditingPostId(null)
      setEditingPostBody("")
      router.refresh()
    }
    return result
  }, null)
  const [inviteState, inviteAction, invitePending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(async (prev, formData) => {
    const result = await inviteGroupMemberAction(prev, formData)
    if (result && "ok" in result && result.ok) {
      setInviteUsername("")
      router.refresh()
    }
    return result
  }, null)
  const [respondInviteState, respondInviteAction, respondInvitePending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(respondGroupInviteAction, null)
  const [memberMgmtState, revokeInviteAction, revokePending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(revokeGroupInviteAction, null)
  const [roleState, roleAction, rolePending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(updateGroupMemberRoleAction, null)
  const [removeState, removeAction, removePending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(async (prev, formData) => {
    const result = await removeGroupMemberAction(prev, formData)
    if (result && "ok" in result && result.ok) {
      setConfirmRemoveUserId(null)
      router.refresh()
    }
    return result
  }, null)

  useEffect(() => {
    if (
      (joinState && "ok" in joinState && joinState.ok) ||
      (leaveState && "ok" in leaveState && leaveState.ok) ||
      (delPostState && "ok" in delPostState && delPostState.ok) ||
      (respondInviteState && "ok" in respondInviteState && respondInviteState.ok) ||
      (memberMgmtState && "ok" in memberMgmtState && memberMgmtState.ok) ||
      (roleState && "ok" in roleState && roleState.ok)
    ) {
      router.refresh()
    }
  }, [
    joinState,
    leaveState,
    delPostState,
    respondInviteState,
    memberMgmtState,
    roleState,
    router,
  ])

  useEffect(() => {
    if (deleteState && "ok" in deleteState && deleteState.ok && deleteState.deleted) {
      router.push(href(lang, "/groups"))
    }
  }, [deleteState, lang, router])

  async function handleLoadMorePosts() {
    if (loadingMore || !morePostsAvailable) return
    setLoadingMore(true)
    try {
      const next = await loadMoreGroupPostsAction(group.id, postsList.length)
      setPostsList((prev) => {
        const seen = new Set(prev.map((item) => item.id))
        return [...prev, ...next.posts.filter((item) => !seen.has(item.id))]
      })
      setMorePostsAvailable(next.hasMore)
    } finally {
      setLoadingMore(false)
    }
  }

  const focusLabel = group.focusCategory
    ? creationCategoryLabels[group.focusCategory][lang]
    : null

  const roleBadge = (role: GroupMemberItem["role"]) => {
    if (role === "owner") return t.ownerBadge[lang]
    if (role === "moderator") return t.moderatorBadge[lang]
    return t.joinedBadge[lang]
  }

  const headerError =
    (joinState && "error" in joinState && joinState.error) ||
    (leaveState && "error" in leaveState && leaveState.error) ||
    (deleteState && "error" in deleteState && deleteState.error) ||
    (respondInviteState && "error" in respondInviteState && respondInviteState.error) ||
    null

  const postActionError =
    (delPostState && "error" in delPostState && delPostState.error) ||
    (editPostState && "error" in editPostState && editPostState.error) ||
    null

  const memberActionError =
    (memberMgmtState && "error" in memberMgmtState && memberMgmtState.error) ||
    (roleState && "error" in roleState && roleState.error) ||
    (removeState && "error" in removeState && removeState.error) ||
    null

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl px-3 py-4 sm:px-6 sm:py-6 lg:px-10">
      <BackLink href={href(lang, "/groups")} className="mb-4">
        {t.backToGroups[lang]}
      </BackLink>

      {viewerPendingInvite && !isMember ? (
        <Alert tone="info" flat className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#ff4f00]" aria-hidden />
              <span className="text-[13px] font-medium text-fg">
                {t.invitedByLabel[lang].replace("{username}", viewerPendingInvite.inviter.username)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <form action={respondInviteAction}>
                <input type="hidden" name="inviteId" value={viewerPendingInvite.id} />
                <input type="hidden" name="decision" value="accepted" />
                <button
                  type="submit"
                  disabled={respondInvitePending}
                  className={socialButtonClass({ variant: "brand", size: "sm" })}
                >
                  {t.acceptInvite[lang]}
                </button>
              </form>
              <form action={respondInviteAction}>
                <input type="hidden" name="inviteId" value={viewerPendingInvite.id} />
                <input type="hidden" name="decision" value="declined" />
                <button
                  type="submit"
                  disabled={respondInvitePending}
                  className={socialButtonClass({ variant: "soft", size: "sm" })}
                >
                  {t.declineInvite[lang]}
                </button>
              </form>
            </div>
          </div>
        </Alert>
      ) : null}

      <section className="border border-line bg-card">
        <div className="h-2 w-full" style={{ backgroundColor: group.accentColor }} />
        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-muted">
                <span>
                  {group.visibility === "public" ? t.visibilityPublic[lang] : t.visibilityInvite[lang]}
                </span>
                {focusLabel ? <span>· {focusLabel}</span> : null}
                <span>· /{group.slug}</span>
              </div>
              <h1 className="mt-1 break-words text-[24px] font-bold tracking-tight text-fg sm:text-[28px]">
                {group.name}
              </h1>
              {group.description ? (
                <p className="mt-2 max-w-2xl whitespace-pre-wrap text-[14px] leading-relaxed text-muted">
                  {group.description}
                </p>
              ) : null}

              <div className="mt-4 flex flex-wrap items-center gap-3 text-[13px] tabular-nums text-muted">
                <Link
                  href={href(lang, `/u/${group.owner.username}`)}
                  className="inline-flex items-center gap-2 text-fg hover:text-[#ff4f00]"
                >
                  <ProfileAvatar
                    src={group.owner.avatarUrl}
                    avatarConfig={group.owner.avatarConfig}
                    userId={group.owner.id}
                    alt={group.owner.username}
                    size="xs"
                    className="border border-line"
                  />
                  <span>
                    {t.hostedBy[lang]} <strong>@{group.owner.username}</strong>
                  </span>
                </Link>
                <span>·</span>
                <span>{t.memberCount[lang].replace("{count}", String(group.memberCount))}</span>
                <span>·</span>
                <span>{t.postCount[lang].replace("{count}", String(group.postCount))}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isMember ? (
                <>
                  <Link
                    href={href(lang, `/create?group=${encodeURIComponent(group.slug)}`)}
                    className={socialButtonClass({ variant: "soft", size: "md" })}
                  >
                    <Pencil width={16} height={16} aria-hidden />
                    <span>{t.drawInGroup[lang]}</span>
                  </Link>
                  <a
                    href={`/api/studio/handoff?lang=${lang}&group=${encodeURIComponent(group.slug)}`}
                    className={socialButtonClass({ variant: "soft", size: "md" })}
                  >
                    <Brush width={16} height={16} aria-hidden />
                    <span>{t.openStudioInGroup[lang]}</span>
                  </a>
                </>
              ) : null}

              {isManager ? (
                <button
                  type="button"
                  onClick={() => setHostChallengeOpen(true)}
                  className={socialButtonClass({ variant: "soft", size: "md" })}
                >
                  <Trophy width={16} height={16} aria-hidden />
                  <span>{t.hostChallenge[lang]}</span>
                </button>
              ) : null}

              {isOwner ? (
                <>
                  <button
                    type="button"
                    onClick={() => setEditOpen(true)}
                    className={socialButtonClass({ variant: "soft", size: "md" })}
                  >
                    <Pencil width={16} height={16} aria-hidden />
                    <span>{t.editTitle[lang]}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete((prev) => !prev)}
                    className={socialButtonClass({
                      variant: "ghost",
                      size: "md",
                      className: "border border-line text-brick hover:bg-brick/10 hover:text-brick",
                    })}
                  >
                    <Trash width={16} height={16} aria-hidden />
                    <span>{t.deleteGroup[lang]}</span>
                  </button>
                </>
              ) : isMember ? (
                <form action={leaveAction}>
                  <input type="hidden" name="groupId" value={group.id} />
                  <button
                    type="submit"
                    disabled={leavePending}
                    className={socialButtonClass({ variant: "soft", size: "md" })}
                  >
                    {leavePending ? t.leaving[lang] : t.leave[lang]}
                  </button>
                </form>
              ) : group.visibility === "public" ? (
                viewerId ? (
                  <form action={joinAction}>
                    <input type="hidden" name="groupId" value={group.id} />
                    <button
                      type="submit"
                      disabled={joinPending}
                      className={socialButtonClass({ variant: "brand", size: "md" })}
                    >
                      <Plus width={16} height={16} aria-hidden />
                      <span>{joinPending ? t.joining[lang] : t.join[lang]}</span>
                    </button>
                  </form>
                ) : (
                  <Link
                    href={loginHref(lang, href(lang, `/groups/${group.slug}`))}
                    className={socialButtonClass({ variant: "brand", size: "md" })}
                  >
                    {t.join[lang]}
                  </Link>
                )
              ) : null}
            </div>
          </div>

          {headerError ? (
            <Alert tone="error" flat className="mt-4">
              {formatCommunityActionError(headerError, lang, "group")}
            </Alert>
          ) : null}

          {confirmDelete && isOwner ? (
            <Alert tone="error" flat className="mt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-[13px]">{t.deleteConfirm[lang]}</p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className={socialButtonClass({ variant: "soft", size: "sm" })}
                  >
                    {t.cancelEdit[lang]}
                  </button>
                  <form action={deleteAction}>
                    <input type="hidden" name="groupId" value={group.id} />
                    <button
                      type="submit"
                      disabled={deletePending}
                      className="inline-flex min-h-9 items-center rounded-[2px] border border-brick bg-brick px-3 text-[13px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {t.deleteGroup[lang]}
                    </button>
                  </form>
                </div>
              </div>
            </Alert>
          ) : null}

          {group.rules ? (
            <div className="mt-5 border-t border-line pt-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                {t.rulesHeading[lang]}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-fg">
                {group.rules}
              </p>
            </div>
          ) : null}
        </div>
      </section>

      <div className="mt-5 flex items-center gap-1 border-b border-line">
        {(
          [
            { key: "feed", label: t.tabFeed[lang], count: group.postCount },
            { key: "challenges", label: t.tabChallenges[lang], count: challenges.length },
            { key: "members", label: t.tabMembers[lang], count: members.length },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={cn(
              "inline-flex min-h-11 items-center gap-2 border-b-2 px-4 text-[14px] font-medium transition-colors",
              activeTab === tab.key
                ? "border-[#ff4f00] text-fg"
                : "border-transparent text-muted hover:text-fg",
            )}
          >
            <span>{tab.label}</span>
            <span className="text-[12px] tabular-nums text-muted">{tab.count}</span>
          </button>
        ))}
      </div>

      {activeTab === "feed" ? (
        <div className="mt-5 space-y-5">
          {isMember ? (
            <form action={postAction} className="border border-line bg-card p-4">
              <input type="hidden" name="groupId" value={group.id} />
              {postState && "error" in postState ? (
                <Alert tone="error" flat className="mb-3">
                  {formatCommunityActionError(postState.error, lang, "group")}
                </Alert>
              ) : null}
              <textarea
                name="body"
                required
                rows={3}
                maxLength={GROUP_POST_BODY_MAX}
                value={postBody}
                onChange={(e) => setPostBody(e.target.value)}
                placeholder={t.composerPlaceholder[lang]}
                className="w-full rounded-[2px] border border-line bg-soft px-3.5 py-2.5 text-[14px] text-fg placeholder:text-muted/70 focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <label htmlFor="group-post-creation" className="sr-only">
                    {t.attachArtwork[lang]}
                  </label>
                  <select
                    id="group-post-creation"
                    name="creationId"
                    value={attachedCreationId}
                    onChange={(e) => setAttachedCreationId(e.target.value)}
                    className="min-h-10 w-full max-w-xs rounded-[2px] border border-line bg-soft px-3 text-[13px] text-fg focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
                  >
                    <option value="">{t.noAttachment[lang]}</option>
                    {eligibleWorks.map((work) => (
                      <option key={work.id} value={work.id}>
                        {work.title}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={postPending || !postBody.trim()}
                  className={socialButtonClass({ variant: "brand", size: "md" })}
                >
                  {postPending ? t.posting[lang] : t.postSubmit[lang]}
                </button>
              </div>
            </form>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-3 border border-line bg-soft px-4 py-3 text-[13px] text-muted">
              <span>{t.joinToPost[lang]}</span>
              {group.visibility !== "public" ? (
                <span className="text-[12px] font-medium text-fg">{t.inviteLockedNotice[lang]}</span>
              ) : null}
            </div>
          )}

          {postActionError ? (
            <Alert tone="error" flat>
              {formatCommunityActionError(postActionError, lang, "group")}
            </Alert>
          ) : null}

          {postsList.length === 0 ? (
            <SocialEmptyState
              className="rounded-none border border-dashed border-line bg-soft px-4 py-10"
              illustration="peeking"
              title={t.postsEmptyTitle[lang]}
              description={t.postsEmptyBody[lang]}
            />
          ) : (
            <div className="space-y-4">
              {postsList.map((post) => {
                const isAuthor = Boolean(viewerId && viewerId === post.author.id)
                const canDelete = Boolean(viewerId && (isAuthor || isManager))
                const canEdit = isAuthor && isMember
                const isEditing = editingPostId === post.id
                const edited = isPostEdited(post.createdAt, post.updatedAt)

                return (
                  <article key={post.id} className="border border-line bg-card p-4">
                    <div className="flex items-start justify-between gap-3">
                      <Link
                        href={href(lang, `/u/${post.author.username}`)}
                        className="flex min-w-0 items-center gap-2.5"
                      >
                        <ProfileAvatar
                          src={post.author.avatarUrl}
                          avatarConfig={post.author.avatarConfig}
                          userId={post.author.id}
                          alt={post.author.username}
                          size="xs"
                          className="border border-line"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-semibold text-fg hover:text-[#ff4f00]">
                            {post.author.displayName?.trim() || `@${post.author.username}`}
                          </p>
                          <p className="text-[12px] text-muted">
                            @{post.author.username} · {formatDayMonthYear(post.createdAt, lang)}
                            {edited ? ` · ${t.editedLabel[lang]}` : ""}
                          </p>
                        </div>
                      </Link>

                      <div className="flex items-center gap-1">
                        {canEdit && !isEditing ? (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPostId(post.id)
                              setEditingPostBody(post.body)
                            }}
                            className="inline-flex min-h-9 items-center px-2.5 text-[12px] font-medium text-muted hover:bg-soft hover:text-fg"
                          >
                            {t.editPost[lang]}
                          </button>
                        ) : null}

                        {canDelete ? (
                          <form action={delPostAction}>
                            <input type="hidden" name="postId" value={post.id} />
                            <button
                              type="submit"
                              disabled={delPostPending}
                              className="inline-flex min-h-9 items-center px-2.5 text-[12px] font-medium text-muted hover:bg-soft hover:text-brick"
                            >
                              {t.deletePost[lang]}
                            </button>
                          </form>
                        ) : null}
                      </div>
                    </div>

                    {isEditing ? (
                      <form action={editPostAction} className="mt-3 grid gap-2">
                        <input type="hidden" name="postId" value={post.id} />
                        <textarea
                          name="body"
                          required
                          rows={3}
                          maxLength={GROUP_POST_BODY_MAX}
                          value={editingPostBody}
                          onChange={(e) => setEditingPostBody(e.target.value)}
                          className="w-full rounded-[2px] border border-line bg-soft px-3 py-2 text-[14px] text-fg focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
                        />
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPostId(null)
                              setEditingPostBody("")
                            }}
                            className={socialButtonClass({ variant: "soft", size: "sm" })}
                          >
                            {t.cancelEdit[lang]}
                          </button>
                          <button
                            type="submit"
                            disabled={editPostPending || !editingPostBody.trim()}
                            className={socialButtonClass({ variant: "brand", size: "sm" })}
                          >
                            {t.savePost[lang]}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <p className="mt-3 whitespace-pre-wrap text-[14px] leading-relaxed text-fg">
                        {post.body}
                      </p>
                    )}

                    {post.creation ? (
                      <Link
                        href={href(lang, `/creation/${post.creation.id}`)}
                        className="mt-3 flex items-center gap-3 border border-line bg-soft p-2.5 transition-colors hover:border-fg/40"
                      >
                        <div className="h-20 w-20 shrink-0 overflow-hidden border border-line bg-card">
                          <PixelArt
                            src={post.creation.cover_url || ""}
                            alt={post.creation.title}
                            variant="thumb"
                            framed={false}
                          />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-[14px] font-semibold text-fg">
                            {post.creation.title}
                          </p>
                          <p className="mt-0.5 text-[12px] text-muted">
                            @{post.creation.author.username}
                            {post.creation.category
                              ? ` · ${creationCategoryLabels[post.creation.category][lang]}`
                              : ""}
                          </p>
                        </div>
                      </Link>
                    ) : null}
                  </article>
                )
              })}

              {morePostsAvailable ? (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => void handleLoadMorePosts()}
                    className={socialButtonClass({ variant: "soft", size: "md" })}
                  >
                    {loadingMore ? t.loadingMorePosts[lang] : t.loadMorePosts[lang]}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {activeTab === "challenges" ? (
        <div className="mt-5">
          {challenges.length === 0 ? (
            <SocialEmptyState
              className="rounded-none border border-dashed border-line bg-soft px-4 py-10"
              illustration="peeking"
              title={t.tabChallenges[lang]}
              description={t.challengesEmptyBody[lang]}
              action={
                isManager ? (
                  <button
                    type="button"
                    onClick={() => setHostChallengeOpen(true)}
                    className={socialButtonClass({ variant: "brand", size: "md" })}
                  >
                    {t.hostChallenge[lang]}
                  </button>
                ) : null
              }
            />
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {challenges.map((ch) => (
                <article
                  key={ch.id}
                  className="flex flex-col border border-line bg-card p-4 transition-colors hover:border-fg/40"
                >
                  <div className="flex items-center justify-between gap-2 text-[12px] font-medium">
                    <span
                      className={cn(
                        "uppercase tracking-[0.06em]",
                        ch.status === "active" ? "text-[#ff4f00]" : "text-muted",
                      )}
                    >
                      {ch.status === "active"
                        ? tc.statusActive[lang]
                        : ch.status === "draft"
                          ? tc.statusDraft[lang]
                          : tc.statusEnded[lang]}
                    </span>
                    <span className="tabular-nums text-muted">
                      {tc.entriesCount[lang].replace("{count}", String(ch.entryCount))}
                    </span>
                  </div>
                  <Link
                    href={href(lang, `/challenges/${ch.slug}`)}
                    className="mt-1.5 text-[16px] font-semibold text-fg hover:text-[#ff4f00]"
                  >
                    {ch.title}
                  </Link>
                  <p className="mt-1.5 line-clamp-2 text-[13px] text-muted">{ch.prompt}</p>
                  <div className="mt-4 flex items-center justify-between border-t border-line pt-3 text-[12px] text-muted">
                    <span>{formatDayMonthYear(ch.endsAt, lang)}</span>
                    <Link
                      href={href(lang, `/challenges/${ch.slug}`)}
                      className="font-semibold text-fg hover:text-[#ff4f00]"
                    >
                      {ch.status === "active" ? tc.submitArtworkCta[lang] : tc.entriesHeading[lang]}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {activeTab === "members" ? (
        <div className="mt-5 space-y-5">
          {memberActionError ? (
            <Alert tone="error" flat>
              {formatCommunityActionError(memberActionError, lang, "group")}
            </Alert>
          ) : null}

          {isManager ? (
            <section className="border border-line bg-card p-4">
              <form action={inviteAction} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="groupId" value={group.id} />
                <div className="min-w-0 flex-1 basis-56">
                  <label
                    htmlFor="group-invite-username"
                    className="block text-[13px] font-semibold text-fg"
                  >
                    {t.inviteByUsername[lang]}
                  </label>
                  <div className="relative mt-1.5">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted">
                      @
                    </span>
                    <input
                      id="group-invite-username"
                      type="text"
                      name="username"
                      required
                      value={inviteUsername}
                      onChange={(e) => setInviteUsername(e.target.value)}
                      placeholder={t.invitePlaceholder[lang]}
                      className="min-h-10 w-full rounded-[2px] border border-line bg-soft pl-7 pr-3 text-[13px] text-fg placeholder:text-muted/70 focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={invitePending || !inviteUsername.trim()}
                  className={socialButtonClass({ variant: "brand", size: "md" })}
                >
                  <UserPlus className="h-4 w-4" aria-hidden />
                  <span>{invitePending ? t.inviting[lang] : t.inviteSubmit[lang]}</span>
                </button>
              </form>

              {inviteState && "error" in inviteState ? (
                <Alert tone="error" flat className="mt-3">
                  {formatCommunityActionError(inviteState.error, lang, "group")}
                </Alert>
              ) : inviteState && "ok" in inviteState && inviteState.ok ? (
                <Alert tone="info" flat className="mt-3">
                  {t.inviteSent[lang]}
                </Alert>
              ) : null}

              {pendingInvites.length > 0 ? (
                <div className="mt-4 border-t border-line pt-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                    {t.pendingInvitesHeading[lang]}
                  </p>
                  <ul className="mt-2 grid gap-2 sm:grid-cols-2">
                    {pendingInvites.map((inv) => (
                      <li
                        key={inv.id}
                        className="flex items-center justify-between gap-3 border border-line bg-soft px-3 py-2"
                      >
                        <Link
                          href={href(lang, `/u/${inv.invitedUser.username}`)}
                          className="min-w-0 truncate text-[13px] font-medium text-fg hover:text-[#ff4f00]"
                        >
                          @{inv.invitedUser.username}
                        </Link>
                        <form action={revokeInviteAction}>
                          <input type="hidden" name="inviteId" value={inv.id} />
                          <button
                            type="submit"
                            disabled={revokePending}
                            className="inline-flex min-h-9 items-center px-2 text-[12px] font-medium text-muted hover:text-brick"
                          >
                            {t.revokeInvite[lang]}
                          </button>
                        </form>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
            {members.map((m) => {
              const canManageTarget = Boolean(isOwner && m.userId !== group.ownerId)
              const confirmingRemove = confirmRemoveUserId === m.userId
              return (
                <div
                  key={m.userId}
                  className="flex flex-col justify-between gap-3 border border-line bg-card p-3"
                >
                  <Link
                    href={href(lang, `/u/${m.profile.username}`)}
                    className="flex items-center gap-3 transition-colors hover:text-[#ff4f00]"
                  >
                    <ProfileAvatar
                      src={m.profile.avatarUrl}
                      avatarConfig={m.profile.avatarConfig}
                      userId={m.profile.id}
                      alt={m.profile.username}
                      size="sm"
                      className="shrink-0 border border-line"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold text-fg">
                        {m.profile.displayName?.trim() || `@${m.profile.username}`}
                      </p>
                      <p className="truncate text-[12px] text-muted">
                        @{m.profile.username} · {roleBadge(m.role)}
                      </p>
                    </div>
                    <Users width={16} height={16} className="shrink-0 text-muted" aria-hidden />
                  </Link>

                  {canManageTarget ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5">
                      <form action={roleAction}>
                        <input type="hidden" name="groupId" value={group.id} />
                        <input type="hidden" name="targetUserId" value={m.userId} />
                        <input
                          type="hidden"
                          name="role"
                          value={m.role === "moderator" ? "member" : "moderator"}
                        />
                        <button
                          type="submit"
                          disabled={rolePending}
                          className="inline-flex min-h-9 items-center gap-1 px-2 text-[12px] font-medium text-muted hover:bg-soft hover:text-fg"
                        >
                          {m.role === "moderator" ? (
                            <ShieldOff className="h-3.5 w-3.5" aria-hidden />
                          ) : (
                            <Shield className="h-3.5 w-3.5" aria-hidden />
                          )}
                          <span>
                            {m.role === "moderator" ? t.demoteMember[lang] : t.promoteMod[lang]}
                          </span>
                        </button>
                      </form>

                      {confirmingRemove ? (
                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-brick">
                            {t.confirmRemoveMember[lang].replace("{username}", m.profile.username)}
                          </span>
                          <form action={removeAction}>
                            <input type="hidden" name="groupId" value={group.id} />
                            <input type="hidden" name="targetUserId" value={m.userId} />
                            <button
                              type="submit"
                              disabled={removePending}
                              className="inline-flex min-h-9 items-center px-2 text-[12px] font-semibold text-brick hover:underline"
                            >
                              {t.confirmAction[lang]}
                            </button>
                          </form>
                          <button
                            type="button"
                            onClick={() => setConfirmRemoveUserId(null)}
                            className="inline-flex min-h-9 items-center px-2 text-[12px] text-muted hover:text-fg"
                          >
                            {t.cancelEdit[lang]}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRemoveUserId(m.userId)}
                          className="inline-flex min-h-9 items-center gap-1 px-2 text-[12px] font-medium text-muted hover:bg-soft hover:text-brick"
                        >
                          <UserMinus className="h-3.5 w-3.5" aria-hidden />
                          <span>{t.removeMember[lang]}</span>
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
        </div>
      ) : null}

      {isOwner ? (
        <CreateGroupDialog
          lang={lang}
          open={editOpen}
          onClose={() => setEditOpen(false)}
          editing={group}
        />
      ) : null}

      {isManager ? (
        <CreateChallengeDialog
          lang={lang}
          open={hostChallengeOpen}
          onClose={() => setHostChallengeOpen(false)}
          groupId={group.id}
          groupName={group.name}
        />
      ) : null}
    </div>
  )
}
