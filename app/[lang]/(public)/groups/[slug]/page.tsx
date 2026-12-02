import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { GroupWorkspace } from "@/components/communities/GroupWorkspace"
import {
  getGroupBySlug,
  listViewerEligibleCreations,
} from "@/features/communities/queries"
import { getCurrentProfile } from "@/lib/auth/session"
import { socialCopy } from "@/lib/copy-social"
import { isLang } from "@/lib/i18n"
import { pageMeta } from "@/lib/meta"
import { groupSlugSchema } from "@/lib/validations/communities"

export const instant = false

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>
}): Promise<Metadata> {
  const { lang, slug } = await params
  if (!isLang(lang) || !groupSlugSchema.safeParse(slug).success) return {}
  const data = await getGroupBySlug(slug, null)
  if (!data.group) {
    return pageMeta({
      lang,
      path: `/groups/${slug}`,
      title: socialCopy.groups.title,
      description: socialCopy.groups.intro,
      noIndex: true,
    })
  }
  return pageMeta({
    lang,
    path: `/groups/${data.group.slug}`,
    title: data.group.name,
    description: data.group.description || socialCopy.groups.intro[lang],
    noIndex: data.group.visibility === "invite_only",
  })
}

export default async function GroupDetailPage({
  params,
}: {
  params: Promise<{ lang: string; slug: string }>
}) {
  const { lang: raw, slug } = await params
  if (!isLang(raw) || !groupSlugSchema.safeParse(slug).success) notFound()
  const lang = raw
  await connection()

  const viewer = await getCurrentProfile()
  const data = await getGroupBySlug(slug, viewer?.id ?? null)
  if (!data.group) notFound()

  const eligibleWorks =
    viewer && data.group.viewerRole
      ? await listViewerEligibleCreations(viewer.id)
      : []

  return (
    <GroupWorkspace
      lang={lang}
      group={data.group}
      members={data.members}
      posts={data.posts}
      hasMorePosts={data.hasMorePosts}
      challenges={data.challenges}
      pendingInvites={data.pendingInvites}
      viewerPendingInvite={data.viewerPendingInvite}
      viewerId={viewer?.id ?? null}
      eligibleWorks={eligibleWorks}
    />
  )
}
