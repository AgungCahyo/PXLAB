"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useActionState, useEffect, useState } from "react"
import { Pencil, Plus, Trash, Trophy, Users } from "pixelarticons/react"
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
  joinGroupAction,
  leaveGroupAction,
  type CommunityModuleActionState,
} from "@/features/communities/actions"
import type {
  ChallengeSummary,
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
  challenges: ChallengeSummary[]
  viewerId: string | null
  eligibleWorks: EligibleWork[]
}

export function GroupWorkspace({
  lang,
  group,
  members,
  posts,
  challenges,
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

  useEffect(() => {
    if (
      (joinState && "ok" in joinState && joinState.ok) ||
      (leaveState && "ok" in leaveState && leaveState.ok) ||
      (delPostState && "ok" in delPostState && delPostState.ok)
    ) {
      router.refresh()
    }
  }, [joinState, leaveState, delPostState, router])

  useEffect(() => {
    if (deleteState && "ok" in deleteState && deleteState.ok && deleteState.deleted) {
      router.push(href(lang, "/groups"))
    }
  }, [deleteState, lang, router])

  const focusLabel = group.focusCategory
    ? creationCategoryLabels[group.focusCategory][lang]
    : null

  const roleBadge = (role: GroupMemberItem["role"]) => {
    if (role === "owner") return t.ownerBadge[lang]
    if (role === "moderator") return t.moderatorBadge[lang]
    return t.joinedBadge[lang]
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl px-3 py-4 sm:px-6 sm:py-6 lg:px-10">
      <BackLink href={href(lang, "/groups")} className="mb-4">
        {t.backToGroups[lang]}
      </BackLink>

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
                <span>{t.postCount[lang].replace("{count}", String(posts.length))}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                    {lang === "id" ? "Batal" : "Cancel"}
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
            { key: "feed", label: t.tabFeed[lang], count: posts.length },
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

          {posts.length === 0 ? (
            <SocialEmptyState
              className="rounded-none border border-dashed border-line bg-soft px-4 py-10"
              illustration="peeking"
              title={t.postsEmptyTitle[lang]}
              description={t.postsEmptyBody[lang]}
            />
          ) : (
            <div className="space-y-4">
              {posts.map((post) => {
                const canDelete = Boolean(viewerId && (viewerId === post.author.id || isManager))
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
                          </p>
                        </div>
                      </Link>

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

                    <p className="mt-3 whitespace-pre-wrap text-[14px] leading-relaxed text-fg">
                      {post.body}
                    </p>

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
                      {ch.status === "active" ? tc.statusActive[lang] : tc.statusEnded[lang]}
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
                      {tc.submitArtworkCta[lang]}
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {activeTab === "members" ? (
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3">
          {members.map((m) => (
            <Link
              key={m.userId}
              href={href(lang, `/u/${m.profile.username}`)}
              className="flex items-center gap-3 border border-line bg-card p-3 transition-colors hover:border-fg/40"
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
          ))}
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
