"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useActionState, useEffect, useState } from "react"
import { Mail } from "lucide-react"
import { Lock, Plus, Search, Users } from "pixelarticons/react"
import { CreateGroupDialog } from "@/components/communities/CreateGroupDialog"
import { formatCommunityActionError } from "@/components/communities/CommunityErrors"
import { ProfileAvatar } from "@/components/profiles/ProfileAvatar"
import { SocialEmptyState } from "@/components/social/SocialEmptyState"
import { socialButtonClass } from "@/components/social/socialButton"
import { Alert } from "@/components/ui/Alert"
import {
  joinGroupAction,
  respondGroupInviteAction,
  type CommunityModuleActionState,
} from "@/features/communities/actions"
import type { GroupInviteItem, GroupSummary } from "@/features/communities/queries"
import { creationCategoryLabels } from "@/lib/copy"
import { socialCopy } from "@/lib/copy-social"
import { href, type Lang } from "@/lib/i18n"
import { loginHref } from "@/lib/paths"
import { cn } from "@/lib/utils"

type Props = {
  lang: Lang
  groups: GroupSummary[]
  pendingInvites?: GroupInviteItem[]
  tab: "discover" | "joined"
  query: string
  memberId: string | null
  failed: boolean
  migrationRequired: boolean
}

function PendingInviteBanner({
  lang,
  invites,
}: {
  lang: Lang
  invites: GroupInviteItem[]
}) {
  const router = useRouter()
  const t = socialCopy.groups
  const [state, action, pending] = useActionState<CommunityModuleActionState, FormData>(
    respondGroupInviteAction,
    null,
  )

  useEffect(() => {
    if (state && "ok" in state && state.ok) {
      if (state.decision === "accepted" && state.slug) {
        router.push(href(lang, `/groups/${state.slug}`))
      } else {
        router.refresh()
      }
    }
  }, [state, lang, router])

  if (invites.length === 0) return null

  return (
    <section
      aria-label={t.pendingInvitesTitle[lang]}
      className="mt-6 border border-line bg-card p-4"
    >
      <div className="flex items-center gap-2">
        <Mail className="h-4 w-4 text-[#ff4f00]" aria-hidden />
        <h2 className="text-[14px] font-semibold text-fg">{t.pendingInvitesTitle[lang]}</h2>
      </div>
      {state && "error" in state ? (
        <Alert tone="error" flat className="mt-3">
          {formatCommunityActionError(state.error, lang, "group")}
        </Alert>
      ) : null}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {invites.map((inv) => (
          <div
            key={inv.id}
            className="flex flex-wrap items-center justify-between gap-3 border border-line bg-soft p-3"
          >
            <div className="min-w-0 flex-1">
              {inv.groupSlug ? (
                <Link
                  href={href(lang, `/groups/${inv.groupSlug}`)}
                  className="block truncate text-[14px] font-semibold text-fg hover:text-[#ff4f00]"
                >
                  {inv.groupName || inv.groupSlug}
                </Link>
              ) : (
                <p className="truncate text-[14px] font-semibold text-fg">
                  {inv.groupName ?? "Group"}
                </p>
              )}
              <p className="text-[12px] text-muted">
                {t.invitedByLabel[lang].replace("{username}", inv.inviter.username)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <form action={action}>
                <input type="hidden" name="inviteId" value={inv.id} />
                <input type="hidden" name="decision" value="accepted" />
                <button
                  type="submit"
                  disabled={pending}
                  className={socialButtonClass({ variant: "brand", size: "sm" })}
                >
                  {t.acceptInvite[lang]}
                </button>
              </form>
              <form action={action}>
                <input type="hidden" name="inviteId" value={inv.id} />
                <input type="hidden" name="decision" value="declined" />
                <button
                  type="submit"
                  disabled={pending}
                  className={socialButtonClass({ variant: "soft", size: "sm" })}
                >
                  {t.declineInvite[lang]}
                </button>
              </form>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function JoinButton({
  lang,
  group,
  memberId,
  onError,
}: {
  lang: Lang
  group: GroupSummary
  memberId: string | null
  onError: (msg: string | null) => void
}) {
  const router = useRouter()
  const t = socialCopy.groups
  const [state, action, pending] = useActionState<CommunityModuleActionState, FormData>(
    joinGroupAction,
    null,
  )

  useEffect(() => {
    if (state && "ok" in state && state.ok) {
      onError(null)
      router.refresh()
    } else if (state && "error" in state) {
      onError(formatCommunityActionError(state.error, lang, "group"))
    }
  }, [state, lang, onError, router])

  if (group.viewerRole) {
    return (
      <Link
        href={href(lang, `/groups/${group.slug}`)}
        className={socialButtonClass({ variant: "soft", size: "sm" })}
      >
        {group.viewerRole === "owner" ? t.ownerBadge[lang] : t.joinedBadge[lang]}
      </Link>
    )
  }

  if (group.visibility !== "public") {
    return (
      <span className="inline-flex min-h-9 items-center gap-1.5 rounded-[2px] border border-line bg-soft px-3 text-[12px] font-medium text-muted">
        <Lock width={14} height={14} aria-hidden />
        {t.visibilityInvite[lang]}
      </span>
    )
  }

  if (!memberId) {
    return (
      <Link
        href={loginHref(lang, href(lang, `/groups/${group.slug}`))}
        className={socialButtonClass({ variant: "soft", size: "sm" })}
      >
        {t.join[lang]}
      </Link>
    )
  }

  return (
    <form action={action}>
      <input type="hidden" name="groupId" value={group.id} />
      <button
        type="submit"
        disabled={pending}
        className={socialButtonClass({ variant: "brand", size: "sm" })}
      >
        {pending ? t.joining[lang] : t.join[lang]}
      </button>
    </form>
  )
}

export function GroupDirectory({
  lang,
  groups,
  pendingInvites = [],
  tab,
  query,
  memberId,
  failed,
  migrationRequired,
}: Props) {
  const t = socialCopy.groups
  const [createOpen, setCreateOpen] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl px-3 py-4 sm:px-6 sm:py-6 lg:px-10">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div className="max-w-2xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">
            {socialCopy.nav.communities[lang]}
          </p>
          <h1 className="mt-1 text-[24px] font-bold tracking-tight text-fg sm:text-[28px]">
            {t.title[lang]}
          </h1>
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{t.intro[lang]}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={href(lang, "/challenges")}
            className={socialButtonClass({ variant: "soft", size: "md" })}
          >
            {socialCopy.nav.challenge[lang]}
          </Link>
          {memberId ? (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className={socialButtonClass({ variant: "brand", size: "md" })}
            >
              <Plus width={18} height={18} aria-hidden />
              <span>{t.createCta[lang]}</span>
            </button>
          ) : (
            <Link
              href={loginHref(lang, href(lang, "/groups"))}
              className={socialButtonClass({ variant: "brand", size: "md" })}
            >
              {t.createCta[lang]}
            </Link>
          )}
        </div>
      </header>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 border border-line bg-card p-1">
          <Link
            href={href(lang, query ? `/groups?q=${encodeURIComponent(query)}` : "/groups")}
            className={cn(
              "inline-flex min-h-9 items-center px-3.5 text-[13px] font-medium transition-colors",
              tab === "discover"
                ? "bg-fg text-bg"
                : "text-muted hover:bg-soft hover:text-fg",
            )}
          >
            {t.tabDiscover[lang]}
          </Link>
          <Link
            href={
              memberId
                ? href(lang, query ? `/groups?tab=joined&q=${encodeURIComponent(query)}` : "/groups?tab=joined")
                : loginHref(lang, href(lang, "/groups?tab=joined"))
            }
            className={cn(
              "inline-flex min-h-9 items-center px-3.5 text-[13px] font-medium transition-colors",
              tab === "joined"
                ? "bg-fg text-bg"
                : "text-muted hover:bg-soft hover:text-fg",
            )}
          >
            {t.tabJoined[lang]}
          </Link>
        </div>

        <form action={href(lang, "/groups")} method="get" className="flex w-full max-w-sm items-center gap-2">
          {tab === "joined" ? <input type="hidden" name="tab" value="joined" /> : null}
          <div className="relative flex-1">
            <Search
              width={16}
              height={16}
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              type="search"
              name="q"
              defaultValue={query}
              placeholder={t.searchPlaceholder[lang]}
              className="min-h-10 w-full rounded-[2px] border border-line bg-soft pl-9 pr-3 text-[13px] text-fg placeholder:text-muted/70 focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
            />
          </div>
          <button type="submit" className={socialButtonClass({ variant: "soft", size: "sm" })}>
            {t.searchAction[lang]}
          </button>
        </form>
      </div>

      <PendingInviteBanner lang={lang} invites={pendingInvites} />

      {joinError ? (
        <Alert tone="error" flat className="mt-4">
          {joinError}
        </Alert>
      ) : null}

      {migrationRequired ? (
        <Alert tone="info" flat className="mt-6">
          {socialCopy.feeds.migrationError[lang]}
        </Alert>
      ) : null}

      {failed ? (
        <SocialEmptyState
          className="mt-6 rounded-none border border-dashed border-line bg-soft px-4 py-10"
          illustration="confused"
          title={t.emptyTitle[lang]}
          description={t.actionError[lang]}
        />
      ) : groups.length === 0 ? (
        <SocialEmptyState
          className="mt-6 rounded-none border border-dashed border-line bg-soft px-4 py-10"
          illustration="peeking"
          title={tab === "joined" ? t.joinedEmptyTitle[lang] : t.emptyTitle[lang]}
          description={tab === "joined" ? t.joinedEmptyBody[lang] : t.emptyBody[lang]}
          action={
            memberId ? (
              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className={socialButtonClass({ variant: "brand", size: "md" })}
              >
                {t.createCta[lang]}
              </button>
            ) : (
              <Link
                href={loginHref(lang, href(lang, "/groups"))}
                className={socialButtonClass({ variant: "brand", size: "md" })}
              >
                {socialCopy.nav.signIn[lang]}
              </Link>
            )
          }
        />
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {groups.map((group) => {
            const focusLabel = group.focusCategory
              ? creationCategoryLabels[group.focusCategory][lang]
              : null
            return (
              <article
                key={group.id}
                className="flex flex-col border border-line bg-card transition-colors hover:border-fg/40"
              >
                <div className="h-1.5 w-full" style={{ backgroundColor: group.accentColor }} />
                <div className="flex flex-1 flex-col p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={href(lang, `/groups/${group.slug}`)}
                        className="block truncate text-[16px] font-semibold tracking-tight text-fg transition-colors hover:text-[#ff4f00]"
                      >
                        {group.name}
                      </Link>
                      <p className="mt-0.5 text-[12px] text-muted">
                        /{group.slug}
                        {focusLabel ? ` · ${focusLabel}` : ""}
                      </p>
                    </div>
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center border border-line bg-soft text-muted">
                      <Users width={16} height={16} aria-hidden />
                    </span>
                  </div>

                  {group.description ? (
                    <p className="mt-3 line-clamp-2 text-[13px] leading-relaxed text-muted">
                      {group.description}
                    </p>
                  ) : null}

                  <div className="mt-auto pt-4">
                    <div className="flex items-center justify-between gap-2 border-t border-line pt-3 text-[12px] tabular-nums text-muted">
                      <span>
                        {t.memberCount[lang].replace("{count}", String(group.memberCount))} ·{" "}
                        {t.postCount[lang].replace("{count}", String(group.postCount))}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-3">
                      <Link
                        href={href(lang, `/u/${group.owner.username}`)}
                        className="flex min-w-0 items-center gap-2 text-[12px] text-muted hover:text-fg"
                      >
                        <ProfileAvatar
                          src={group.owner.avatarUrl}
                          avatarConfig={group.owner.avatarConfig}
                          userId={group.owner.id}
                          alt={group.owner.username}
                          size="xs"
                          className="border border-line"
                        />
                        <span className="truncate">@{group.owner.username}</span>
                      </Link>

                      <JoinButton
                        lang={lang}
                        group={group}
                        memberId={memberId}
                        onError={setJoinError}
                      />
                    </div>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {memberId ? (
        <CreateGroupDialog lang={lang} open={createOpen} onClose={() => setCreateOpen(false)} />
      ) : null}
    </div>
  )
}
