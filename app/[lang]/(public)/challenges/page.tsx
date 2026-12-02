import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { ChallengeDirectory } from "@/components/communities/ChallengeDirectory"
import { listChallenges } from "@/features/communities/queries"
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
    path: "/challenges",
    title: socialCopy.challenges.title,
    description: socialCopy.challenges.intro,
  })
}

export default async function ChallengesPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>
  searchParams: Promise<{ status?: string }>
}) {
  const { lang: raw } = await params
  if (!isLang(raw)) notFound()
  const lang = raw
  await connection()

  const sp = await searchParams
  const statusFilter =
    sp.status === "ended" ? "ended" : sp.status === "all" ? "all" : "active"

  const viewer = await getCurrentProfile()
  const result = await listChallenges({
    status: statusFilter,
    viewerId: viewer?.id ?? null,
  })

  return (
    <ChallengeDirectory
      lang={lang}
      challenges={result.items}
      statusFilter={statusFilter}
      memberId={viewer?.id ?? null}
      failed={result.failed}
      migrationRequired={result.migrationRequired}
      serverNowMs={result.serverNowMs}
    />
  )
}
