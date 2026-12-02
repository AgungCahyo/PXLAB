"use client"

import { useState } from "react"
import Link from "next/link"
import { Dialog } from "@/components/ui/Dialog"
import { FollowButton } from "@/components/community/FollowButton"
import { ProfileAvatar } from "@/components/profiles/ProfileAvatar"
import { socialButtonClass } from "@/components/social/socialButton"
import { loadProfileFollowsAction } from "@/features/community/actions"
import type { ProfileFollowEntry } from "@/features/community/follows"
import { socialCopy } from "@/lib/copy-social"
import { href, type Lang } from "@/lib/i18n"

export function ProfileFollowStatsButtons({
  lang,
  profileId,
  profileUsername,
  followerCount,
  followingCount,
  viewerId,
}: {
  lang: Lang
  profileId: string
  profileUsername: string
  followerCount: number
  followingCount: number
  viewerId: string | null
}) {
  const t = socialCopy.profile
  const [openKind, setOpenKind] = useState<"followers" | "following" | null>(null)
  const [items, setItems] = useState<ProfileFollowEntry[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(false)

  async function openList(kind: "followers" | "following") {
    setOpenKind(kind)
    setItems([])
    setHasMore(false)
    setLoading(true)
    try {
      const res = await loadProfileFollowsAction({ profileId, kind, offset: 0 })
      setItems(res.items)
      setHasMore(res.hasMore)
    } finally {
      setLoading(false)
    }
  }

  async function loadMore() {
    if (!openKind || loading || !hasMore) return
    setLoading(true)
    try {
      const res = await loadProfileFollowsAction({
        profileId,
        kind: openKind,
        offset: items.length,
      })
      setItems((prev) => [...prev, ...res.items])
      setHasMore(res.hasMore)
    } finally {
      setLoading(false)
    }
  }

  const returnPath = href(lang, `/u/${profileUsername}`)
  const dialogTitle = openKind === "following" ? t.followingTitle[lang] : t.followersTitle[lang]

  return (
    <>
      <li>
        <button
          type="button"
          onClick={() => void openList("followers")}
          className="inline-flex min-h-9 items-center gap-1.5 text-muted transition-colors hover:text-[#ff4f00]"
        >
          <span className="font-semibold text-fg">{followerCount}</span>
          <span>{t.followersCountLabel[lang]}</span>
        </button>
      </li>
      <li>
        <button
          type="button"
          onClick={() => void openList("following")}
          className="inline-flex min-h-9 items-center gap-1.5 text-muted transition-colors hover:text-[#ff4f00]"
        >
          <span className="font-semibold text-fg">{followingCount}</span>
          <span>{t.followingCountLabel[lang]}</span>
        </button>
      </li>

      <Dialog
        open={openKind !== null}
        onClose={() => setOpenKind(null)}
        title={dialogTitle}
        tone="social"
        size="md"
      >
        <div className="mb-4 flex border-b border-line">
          <button
            type="button"
            onClick={() => void openList("followers")}
            className={`min-h-10 border-b-2 px-4 text-[13px] font-medium transition-colors ${
              openKind === "followers"
                ? "border-[#ff4f00] text-fg"
                : "border-transparent text-muted hover:text-fg"
            }`}
          >
            {t.followersTitle[lang]} ({followerCount})
          </button>
          <button
            type="button"
            onClick={() => void openList("following")}
            className={`min-h-10 border-b-2 px-4 text-[13px] font-medium transition-colors ${
              openKind === "following"
                ? "border-[#ff4f00] text-fg"
                : "border-transparent text-muted hover:text-fg"
            }`}
          >
            {t.followingTitle[lang]} ({followingCount})
          </button>
        </div>

        {loading && items.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted">…</p>
        ) : items.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-muted">
            {openKind === "following" ? t.noFollowing[lang] : t.noFollowers[lang]}
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((entry) => {
              const label = entry.displayName?.trim() || entry.username
              return (
                <li key={entry.id} className="flex items-center justify-between gap-3 py-3">
                  <Link
                    href={href(lang, `/u/${entry.username}`)}
                    onClick={() => setOpenKind(null)}
                    className="flex min-w-0 flex-1 items-center gap-3 hover:opacity-85"
                  >
                    <ProfileAvatar
                      src={entry.avatarUrl}
                      avatarConfig={entry.avatarConfig}
                      userId={entry.id}
                      alt={label}
                      size="sm"
                      className="shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-medium text-fg">{label}</p>
                      <p className="truncate text-[12px] text-muted">@{entry.username}</p>
                    </div>
                  </Link>
                  {viewerId !== entry.id ? (
                    <FollowButton
                      lang={lang}
                      userId={entry.id}
                      username={entry.username}
                      initialFollowing={entry.viewerFollowing}
                      isMember={Boolean(viewerId)}
                      returnPath={returnPath}
                      compact
                    />
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}

        {hasMore ? (
          <div className="mt-4 flex justify-center">
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadMore()}
              className={socialButtonClass({ variant: "soft", size: "sm" })}
            >
              {t.loadMoreFollows[lang]}
            </button>
          </div>
        ) : null}
      </Dialog>
    </>
  )
}
