import Link from "next/link"
import type { ReactNode } from "react"

import { CreationCard } from "@/components/creations/CreationCard"
import { SocialEmptyState } from "@/components/social/SocialEmptyState"
import { socialButtonClass } from "@/components/social/socialButton"
import { socialCopy } from "@/lib/copy-social"
import { href, type Lang } from "@/lib/i18n"
import type { CreationCard as CreationCardData } from "@/features/creations/queries"

export function CollectionShell({
  title,
  description,
  count,
  lang,
  children,
}: {
  title: string
  description: string
  count?: number
  lang?: Lang
  children: ReactNode
}) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl px-4 py-6 sm:px-6 sm:py-8 lg:px-10">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div className="max-w-2xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">PXLB</p>
          <h1 className="mt-1.5 text-[24px] font-semibold tracking-tight text-fg sm:text-[30px]">{title}</h1>
          <p className="mt-2 text-[14px] leading-relaxed text-muted">{description}</p>
        </div>
        {typeof count === "number" && lang ? (
          <p className="rounded-[2px] border border-line bg-soft px-2.5 py-1 text-[12px] font-medium tabular-nums text-muted">
            {socialCopy.feeds.countLabel[lang].replace("{count}", String(count))}
          </p>
        ) : null}
      </header>
      {children}
    </div>
  )
}

export function FeedGrid({
  lang,
  items,
  emptyTitle,
  emptyDescription,
  illustration = "curious",
}: {
  lang: Lang
  items: CreationCardData[]
  emptyTitle?: string
  emptyDescription?: string
  illustration?: "peeking" | "confused" | "curious" | "drawing" | "celebrating" | "sleeping"
}) {
  const t = socialCopy.feeds
  if (!items.length) {
    return (
      <div className="rounded-none border border-line bg-card p-8">
        <SocialEmptyState
          illustration={illustration}
          title={emptyTitle ?? t.emptyTitle[lang]}
          description={emptyDescription ?? t.emptyDescription[lang]}
          action={
            <Link
              href={href(lang, "/explore")}
              className={socialButtonClass({ variant: "brand" })}
            >
              {socialCopy.nav.explore[lang]}
            </Link>
          }
        />
      </div>
    )
  }

  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((item) => (
        <li key={item.id} className="min-w-0">
          <CreationCard creation={item} lang={lang} />
        </li>
      ))}
    </ul>
  )
}
