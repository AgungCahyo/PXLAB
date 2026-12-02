"use client"

import Link from "next/link"
import { useState } from "react"
import { Plus, Trophy } from "pixelarticons/react"
import { CreateChallengeDialog } from "@/components/communities/CreateChallengeDialog"
import { PixelArt } from "@/components/creations/PixelArt"
import { ProfileAvatar } from "@/components/profiles/ProfileAvatar"
import { SocialEmptyState } from "@/components/social/SocialEmptyState"
import { socialButtonClass } from "@/components/social/socialButton"
import { Alert } from "@/components/ui/Alert"
import type { ChallengeSummary } from "@/features/communities/queries"
import { creationCategoryLabels } from "@/lib/copy"
import { socialCopy } from "@/lib/copy-social"
import { formatDayMonthYear } from "@/lib/format"
import { href, type Lang } from "@/lib/i18n"
import { loginHref } from "@/lib/paths"
import { cn } from "@/lib/utils"

type Props = {
  lang: Lang
  challenges: ChallengeSummary[]
  statusFilter: "active" | "ended" | "all"
  memberId: string | null
  failed: boolean
  migrationRequired: boolean
  serverNowMs: number
}

function formatRemaining(
  endsAt: string,
  status: ChallengeSummary["status"],
  nowMs: number,
  lang: Lang,
): string {
  const t = socialCopy.challenges
  if (status === "ended") {
    return t.endedOn[lang].replace("{date}", formatDayMonthYear(endsAt, lang))
  }
  const diffMs = Date.parse(endsAt) - nowMs
  if (diffMs <= 0) {
    return t.endedOn[lang].replace("{date}", formatDayMonthYear(endsAt, lang))
  }
  const hours = Math.floor(diffMs / (60 * 60 * 1000))
  if (hours < 1) return t.endingSoon[lang]
  if (hours < 24) return t.hoursLeft[lang].replace("{hours}", String(hours))
  const days = Math.ceil(diffMs / (24 * 60 * 60 * 1000))
  return t.daysLeft[lang].replace("{days}", String(days))
}

export function ChallengeDirectory({
  lang,
  challenges,
  statusFilter,
  memberId,
  failed,
  migrationRequired,
  serverNowMs,
}: Props) {
  const t = socialCopy.challenges
  const [createOpen, setCreateOpen] = useState(false)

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
            href={href(lang, "/groups")}
            className={socialButtonClass({ variant: "soft", size: "md" })}
          >
            {socialCopy.nav.groups[lang]}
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
              href={loginHref(lang, href(lang, "/challenges"))}
              className={socialButtonClass({ variant: "brand", size: "md" })}
            >
              {t.createCta[lang]}
            </Link>
          )}
        </div>
      </header>

      <div className="mt-5 flex items-center gap-1 border border-line bg-card p-1 w-fit">
        {(
          [
            { key: "active", label: t.tabActive[lang], to: "/challenges" },
            { key: "ended", label: t.tabEnded[lang], to: "/challenges?status=ended" },
            { key: "all", label: t.tabAll[lang], to: "/challenges?status=all" },
          ] as const
        ).map((item) => (
          <Link
            key={item.key}
            href={href(lang, item.to)}
            className={cn(
              "inline-flex min-h-9 items-center px-3.5 text-[13px] font-medium transition-colors",
              statusFilter === item.key
                ? "bg-fg text-bg"
                : "text-muted hover:bg-soft hover:text-fg",
            )}
          >
            {item.label}
          </Link>
        ))}
      </div>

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
      ) : challenges.length === 0 ? (
        <SocialEmptyState
          className="mt-6 rounded-none border border-dashed border-line bg-soft px-4 py-10"
          illustration="peeking"
          title={t.emptyTitle[lang]}
          description={t.emptyBody[lang]}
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
                href={loginHref(lang, href(lang, "/challenges"))}
                className={socialButtonClass({ variant: "brand", size: "md" })}
              >
                {socialCopy.nav.signIn[lang]}
              </Link>
            )
          }
        />
      ) : (
        <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
          {challenges.map((ch) => {
            const canvasLabel = ch.canvasPreset
              ? creationCategoryLabels[ch.canvasPreset][lang]
              : null
            return (
              <article
                key={ch.id}
                className="flex flex-col border border-line bg-card transition-colors hover:border-fg/40"
              >
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.1em]",
                        ch.status === "active" ? "text-[#ff4f00]" : "text-muted",
                      )}
                    >
                      <Trophy width={14} height={14} aria-hidden />
                      {ch.status === "active"
                        ? t.statusActive[lang]
                        : ch.status === "draft"
                          ? t.statusDraft[lang]
                          : t.statusEnded[lang]}
                    </span>
                    <span className="text-[12px] tabular-nums text-muted">
                      {formatRemaining(ch.endsAt, ch.status, serverNowMs, lang)}
                    </span>
                  </div>

                  <Link
                    href={href(lang, `/challenges/${ch.slug}`)}
                    className="mt-2 block text-[18px] font-semibold tracking-tight text-fg transition-colors hover:text-[#ff4f00]"
                  >
                    {ch.title}
                  </Link>

                  <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-muted">
                    {ch.prompt}
                  </p>

                  {ch.themeTag || canvasLabel || ch.groupName ? (
                    <p className="mt-3 text-[12px] text-muted">
                      {[
                        ch.themeTag ? `#${ch.themeTag}` : null,
                        canvasLabel,
                        ch.groupName ? ch.groupName : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  ) : null}

                  {ch.paletteConstraint.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-1">
                      {ch.paletteConstraint.slice(0, 8).map((hex) => (
                        <span
                          key={hex}
                          title={hex}
                          className="h-4 w-4 rounded-[1px] border border-line"
                          style={{ backgroundColor: hex }}
                        />
                      ))}
                    </div>
                  ) : null}

                  {ch.previewCovers.length > 0 ? (
                    <div className="mt-4 grid grid-cols-4 gap-2">
                      {ch.previewCovers.map((cover) => (
                        <Link
                          key={cover.id}
                          href={href(lang, `/creation/${cover.id}`)}
                          className="aspect-square overflow-hidden border border-line bg-soft"
                        >
                          <PixelArt
                            src={cover.coverUrl}
                            alt={cover.title}
                            variant="thumb"
                            framed={false}
                          />
                        </Link>
                      ))}
                    </div>
                  ) : null}

                  <div className="mt-auto flex items-center justify-between gap-3 border-t border-line pt-3.5 mt-4">
                    <Link
                      href={href(lang, `/u/${ch.creator.username}`)}
                      className="flex min-w-0 items-center gap-2 text-[12px] text-muted hover:text-fg"
                    >
                      <ProfileAvatar
                        src={ch.creator.avatarUrl}
                        avatarConfig={ch.creator.avatarConfig}
                        userId={ch.creator.id}
                        alt={ch.creator.username}
                        size="xs"
                        className="border border-line"
                      />
                      <span className="truncate">
                        @{ch.creator.username} ·{" "}
                        {t.entriesCount[lang].replace("{count}", String(ch.entryCount))}
                      </span>
                    </Link>

                    <Link
                      href={href(lang, `/challenges/${ch.slug}`)}
                      className={socialButtonClass({
                        variant: ch.status === "active" ? "brand" : "soft",
                        size: "sm",
                      })}
                    >
                      {ch.status === "active" ? t.submitArtworkCta[lang] : t.entriesHeading[lang]}
                    </Link>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {memberId ? (
        <CreateChallengeDialog lang={lang} open={createOpen} onClose={() => setCreateOpen(false)} />
      ) : null}
    </div>
  )
}
