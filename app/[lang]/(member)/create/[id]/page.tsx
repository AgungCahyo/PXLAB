import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { connection } from "next/server"
import { PlaygroundForm } from "../../../../../components/creations/PlaygroundForm"
import { StudioForm } from "@/components/creations/StudioForm"
import { PageHeader } from "@/components/ui/PageHeader"
import { getChallengeBySlug, getGroupBySlug } from "@/features/communities/queries"
import { getOwnedCreation, getPublishedCreation, loadOwnedPixelSource } from "@/features/creations/queries"
import { getSessionUserId } from "@/lib/auth/session"
import { displayTitle } from "@/lib/creations"
import { copy } from "../../../../../lib/copy"
import { isLang } from "@/lib/i18n"
import { pageMeta } from "@/lib/meta"
import { studioProjectIdFromContent } from "@/lib/studio/publish"
import { challengeSlugSchema, groupSlugSchema } from "@/lib/validations/communities"
import { creationIdSchema } from "@/lib/validations/creation"

export const instant = false

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string; id: string }>
}): Promise<Metadata> {
  const { lang } = await params
  if (!isLang(lang)) return {}
  return pageMeta({
    lang,
    path: "/create",
    title: copy.createTitle,
    description: copy.createMeta,
    noIndex: true,
  })
}

export default async function EditCreationPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string; id: string }>
  searchParams: Promise<{ challenge?: string; group?: string }>
}) {
  const { lang: raw, id } = await params
  if (!isLang(raw) || !creationIdSchema.safeParse(id).success) notFound()
  await connection()
  const creation = await getOwnedCreation(id)
  if (!creation) notFound()

  const sp = await searchParams
  const rawChallengeSlug = typeof sp.challenge === "string" ? sp.challenge.trim().toLowerCase() : ""
  const rawGroupSlug = typeof sp.group === "string" ? sp.group.trim().toLowerCase() : ""
  const challengeSlug = challengeSlugSchema.safeParse(rawChallengeSlug).success ? rawChallengeSlug : ""
  const groupSlug = groupSlugSchema.safeParse(rawGroupSlug).success ? rawGroupSlug : ""

  const studioProjectId = creation.type === "pixel" ? studioProjectIdFromContent(creation.content) : null
  if (studioProjectId) {
    const q = new URLSearchParams({ lang: raw, project: studioProjectId })
    if (challengeSlug) q.set("challenge", challengeSlug)
    if (groupSlug) q.set("group", groupSlug)
    redirect(`/api/studio/handoff?${q.toString()}`)
  }

  const viewerId = await getSessionUserId()
  const [pixel, remixParent, challengeRes, groupRes] = await Promise.all([
    creation.type === "pixel" ? loadOwnedPixelSource(creation) : Promise.resolve({ source: null, broken: false }),
    creation.type === "pixel" && creation.forked_from
      ? getPublishedCreation(creation.forked_from)
      : Promise.resolve(null),
    creation.type === "pixel" && challengeSlug
      ? getChallengeBySlug(challengeSlug, viewerId)
      : Promise.resolve(null),
    creation.type === "pixel" && groupSlug
      ? getGroupBySlug(groupSlug, viewerId)
      : Promise.resolve(null),
  ])

  const challengeContext =
    challengeRes?.challenge
      ? {
          id: challengeRes.challenge.id,
          slug: challengeRes.challenge.slug,
          title: challengeRes.challenge.title,
        }
      : null

  const groupContext =
    groupRes?.group
      ? {
          id: groupRes.group.id,
          slug: groupRes.group.slug,
          name: groupRes.group.name,
        }
      : null

  if (creation.type === "pixel") {
    return (
      <PlaygroundForm
        lang={raw}
        creation={creation}
        initialSource={pixel.source}
        loadBroken={pixel.broken}
        remixOf={
          remixParent
            ? {
                id: remixParent.id,
                title: remixParent.title,
                authorUsername: remixParent.author.username,
              }
            : null
        }
        challengeContext={challengeContext}
        groupContext={groupContext}
      />
    )
  }

  return (
    <div data-chrome="studio" className="mx-auto max-w-5xl px-5 py-16 sm:px-8 lg:px-16">
      <PageHeader title={copy.createEdit[raw]} intro={displayTitle(creation.title, raw)} />
      <div className="mt-10">
        <StudioForm lang={raw} creation={creation} />
      </div>
    </div>
  )
}
