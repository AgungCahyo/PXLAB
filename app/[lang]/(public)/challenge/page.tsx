import { notFound, redirect } from "next/navigation"
import { href, isLang } from "@/lib/i18n"

export default async function LegacyChallengeRedirectPage({
  params,
}: {
  params: Promise<{ lang: string }>
}) {
  const { lang } = await params
  if (!isLang(lang)) notFound()
  redirect(href(lang, "/challenges"))
}
