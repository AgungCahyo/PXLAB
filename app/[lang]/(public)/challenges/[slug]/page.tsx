import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { ChallengeDetail } from "@/components/communities/ChallengeDetail"
import {
  getChallengeBySlug,
  listViewerEligibleCreations,
} from "@/features/communities/queries"
import { getCurrentProfile } from "@/lib/auth/session"
import { socialCopy } from "@/lib/copy-social"
import { isLang } from "@/lib/i18n"
import { pageMeta } from "@/lib/meta"
import { challengeSlugSchema } from "@/lib/validations/communities"

export const instant = false

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>
}): Promise<Metadata> {
  const { lang, slug } = await params
  if (!isLang(lang) || !challengeSlugSchema.safeParse(slug).success) return {}
  const data = await getChallengeBySlug(slug, null)
  if (!data.challenge) {
    return pageMeta({
      lang,
      path: `/challenges/${slug}`,
      title: socialCopy.challenges.title,
      description: socialCopy.challenges.intro,
      noIndex: true,
    })
  }
  return pageMeta({
    lang,
    path: `/challenges/${data.challenge.slug}`,
    title: data.challenge.title,
    description: data.challenge.prompt.slice(0, 140),
    noIndex: Boolean(data.challenge.groupId),
  })
}

export default async function ChallengeDetailPage({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>
}) {
  const { lang: raw, slug } = await params
  if (!isLang(raw) || !challengeSlugSchema.safeParse(slug).success) notFound()
  const lang = raw
  await connection()

  const viewer = await getCurrentProfile()
  const data = await getChallengeBySlug(slug, viewer?.id ?? null)
  if (!data.challenge) notFound()

  const eligibleWorks = viewer ? await listViewerEligibleCreations(viewer.id) : []

  return (
    <ChallengeDetail
      lang={lang}
      challenge={data.challenge}
      entries={data.entries}
      viewerId={viewer?.id ?? null}
      isGroupMember={data.isGroupMember}
      eligibleWorks={eligibleWorks}
    />
  )
}
