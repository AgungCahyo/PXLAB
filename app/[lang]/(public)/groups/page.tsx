import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { GroupDirectory } from "@/components/communities/GroupDirectory"
import {
  listGroups,
  listPendingGroupInvitesForUser,
} from "@/features/communities/queries"
import { getCurrentProfile } from "@/lib/auth/session"
import { socialCopy } from "@/lib/copy-social"
import { isLang } from "@/lib/i18n"
import { pageMeta } from "@/lib/meta"

export const instant = false

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>
}): Promise<Metadata> {
  const { lang } = await params
  if (!isLang(lang)) return {}
  return pageMeta({
    lang,
    path: "/groups",
    title: socialCopy.groups.title,
    description: socialCopy.groups.intro,
  })
}

export default async function GroupsPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>
  searchParams: Promise<{ tab?: string; q?: string }>
}) {
  const { lang: raw } = await params
  if (!isLang(raw)) notFound()
  const lang = raw
  await connection()

  const sp = await searchParams
  const tab = sp.tab === "joined" ? "joined" : "discover"
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) : ""

  const viewer = await getCurrentProfile()
  const [result, pendingInvites] = await Promise.all([
    listGroups({
      tab,
      q,
      viewerId: viewer?.id ?? null,
    }),
    viewer ? listPendingGroupInvitesForUser(viewer.id) : Promise.resolve([]),
  ])

  return (
    <GroupDirectory
      lang={lang}
      groups={result.items}
      pendingInvites={pendingInvites}
      tab={tab}
      query={q}
      memberId={viewer?.id ?? null}
      failed={result.failed}
      migrationRequired={result.migrationRequired}
    />
  )
}
