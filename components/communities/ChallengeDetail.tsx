"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useActionState, useEffect, useState } from "react"
import { Brush, Pencil, Plus, Trash, Trophy } from "pixelarticons/react"
import { CreateChallengeDialog } from "@/components/communities/CreateChallengeDialog"
import { formatCommunityActionError } from "@/components/communities/CommunityErrors"
import { CreationCard } from "@/components/creations/CreationCard"
import { PixelArt } from "@/components/creations/PixelArt"
import { ProfileAvatar } from "@/components/profiles/ProfileAvatar"
import { SocialEmptyState } from "@/components/social/SocialEmptyState"
import { socialButtonClass } from "@/components/social/socialButton"
import { Alert } from "@/components/ui/Alert"
import { BackLink } from "@/components/ui/BackLink"
import { Dialog } from "@/components/ui/Dialog"
import { Textarea } from "@/components/ui/Textarea"
import {
  deleteChallengeAction,
  submitChallengeEntryAction,
  updateChallengeStatusAction,
  withdrawChallengeEntryAction,
  type CommunityModuleActionState,
} from "@/features/communities/actions"
import type { ChallengeEntryItem, ChallengeSummary } from "@/features/communities/queries"
import { challengeMatchesCanvasPreset } from "@/lib/auth/permissions"
import { creationCategoryLabels } from "@/lib/copy"
import { socialCopy } from "@/lib/copy-social"
import { formatDayMonthYear } from "@/lib/format"
import { href, type Lang } from "@/lib/i18n"
import { loginHref } from "@/lib/paths"
import {
  CHALLENGE_ENTRIES_PER_USER_MAX,
  CHALLENGE_ENTRY_NOTE_MAX,
  type CreationCategory,
} from "@/lib/site"
import { cn } from "@/lib/utils"

type EligibleWork = {
  id: string
  title: string
  coverUrl: string
  category: CreationCategory | null
}

type Props = {
  lang: Lang
  challenge: ChallengeSummary
  entries: ChallengeEntryItem[]
  viewerId: string | null
  isGroupMember: boolean
  eligibleWorks: EligibleWork[]
}

export function ChallengeDetail({
  lang,
  challenge,
  entries,
  viewerId,
  isGroupMember,
  eligibleWorks,
}: Props) {
  const router = useRouter()
  const t = socialCopy.challenges

  const [submitOpen, setSubmitOpen] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [selectedCreationId, setSelectedCreationId] = useState("")
  const [confirmDelete, setConfirmDelete] = useState(false)

  const isCreator = Boolean(viewerId && viewerId === challenge.creatorId)
  const isActive = challenge.status === "active"
  const isDraft = challenge.status === "draft"
  const submittedIds = new Set(entries.map((e) => e.creationId))
  const ownEntriesCount = viewerId ? entries.filter((e) => e.userId === viewerId).length : 0
  const maxReached = ownEntriesCount >= CHALLENGE_ENTRIES_PER_USER_MAX
  const groupLocked = Boolean(challenge.groupId && !isGroupMember)

  const [submitState, submitAction, submitPending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(async (prev, formData) => {
    const result = await submitChallengeEntryAction(prev, formData)
    if (result && "ok" in result && result.ok) {
      setSubmitOpen(false)
      setSelectedCreationId("")
      router.refresh()
    }
    return result
  }, null)
  const [withdrawState, withdrawAction, withdrawPending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(withdrawChallengeEntryAction, null)
  const [statusState, statusAction, statusPending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(updateChallengeStatusAction, null)
  const [deleteState, deleteAction, deletePending] = useActionState<
    CommunityModuleActionState,
    FormData
  >(deleteChallengeAction, null)

  useEffect(() => {
    if (
      (withdrawState && "ok" in withdrawState && withdrawState.ok) ||
      (statusState && "ok" in statusState && statusState.ok)
    ) {
      router.refresh()
    }
  }, [withdrawState, statusState, router])

  useEffect(() => {
    if (deleteState && "ok" in deleteState && deleteState.ok && deleteState.deleted) {
      router.push(href(lang, "/challenges"))
    }
  }, [deleteState, lang, router])

  const canvasLabel = challenge.canvasPreset
    ? creationCategoryLabels[challenge.canvasPreset][lang]
    : null

  const createChallengeHref = href(
    lang,
    `/create?challenge=${encodeURIComponent(challenge.slug)}`,
  )
  const studioHandoffPath = `/api/studio/handoff?lang=${lang}&challenge=${encodeURIComponent(
    challenge.slug,
  )}`

  const headerError =
    (statusState && "error" in statusState && statusState.error) ||
    (deleteState && "error" in deleteState && deleteState.error) ||
    null

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl px-3 py-4 sm:px-6 sm:py-6 lg:px-10">
      <BackLink href={href(lang, "/challenges")} className="mb-4">
        {t.backToChallenges[lang]}
      </BackLink>

      <section className="border border-line bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium">
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 uppercase tracking-[0.1em]",
                  isActive ? "text-[#ff4f00]" : "text-muted",
                )}
              >
                <Trophy width={14} height={14} aria-hidden />
                {isActive
                  ? t.statusActive[lang]
                  : isDraft
                    ? t.statusDraft[lang]
                    : t.statusEnded[lang]}
              </span>
              <span className="text-muted">·</span>
              <span className="tabular-nums text-muted">
                {(isActive || isDraft ? t.endsOn[lang] : t.endedOn[lang]).replace(
                  "{date}",
                  formatDayMonthYear(challenge.endsAt, lang),
                )}
              </span>
              {challenge.groupSlug && challenge.groupName ? (
                <>
                  <span className="text-muted">·</span>
                  <Link
                    href={href(lang, `/groups/${challenge.groupSlug}`)}
                    className="text-fg underline decoration-line underline-offset-4 hover:text-[#ff4f00]"
                  >
                    {t.hostedInGroup[lang]}: {challenge.groupName}
                  </Link>
                </>
              ) : null}
            </div>

            <h1 className="mt-2 break-words text-[24px] font-bold tracking-tight text-fg sm:text-[30px]">
              {challenge.title}
            </h1>

            <p className="mt-2 max-w-3xl whitespace-pre-wrap text-[14px] leading-relaxed text-muted">
              {challenge.prompt}
            </p>

            <div className="mt-4 flex flex-wrap items-center gap-3 text-[13px] tabular-nums text-muted">
              <Link
                href={href(lang, `/u/${challenge.creator.username}`)}
                className="inline-flex items-center gap-2 text-fg hover:text-[#ff4f00]"
              >
                <ProfileAvatar
                  src={challenge.creator.avatarUrl}
                  avatarConfig={challenge.creator.avatarConfig}
                  userId={challenge.creator.id}
                  alt={challenge.creator.username}
                  size="xs"
                  className="border border-line"
                />
                <span>@{challenge.creator.username}</span>
              </Link>
              <span>·</span>
              <span>{t.entriesCount[lang].replace("{count}", String(entries.length))}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isActive ? (
              viewerId ? (
                <button
                  type="button"
                  disabled={groupLocked || maxReached}
                  onClick={() => setSubmitOpen(true)}
                  className={socialButtonClass({ variant: "brand", size: "md" })}
                >
                  <Plus width={18} height={18} aria-hidden />
                  <span>{t.submitArtworkCta[lang]}</span>
                </button>
              ) : (
                <Link
                  href={loginHref(lang, href(lang, `/challenges/${challenge.slug}`))}
                  className={socialButtonClass({ variant: "brand", size: "md" })}
                >
                  {t.submitArtworkCta[lang]}
                </Link>
              )
            ) : null}

            <Link
              href={createChallengeHref}
              className={socialButtonClass({ variant: "soft", size: "md" })}
            >
              {t.drawHereCta[lang]}
            </Link>

            <a
              href={viewerId ? studioHandoffPath : loginHref(lang, studioHandoffPath)}
              className={socialButtonClass({ variant: "soft", size: "md" })}
            >
              <Brush width={16} height={16} aria-hidden />
              <span>{t.drawStudioCta[lang]}</span>
            </a>

            {isCreator ? (
              <>
                <button
                  type="button"
                  onClick={() => setEditOpen(true)}
                  className={socialButtonClass({ variant: "soft", size: "md" })}
                >
                  <Pencil width={16} height={16} aria-hidden />
                  <span>{t.editCta[lang]}</span>
                </button>

                <form action={statusAction}>
                  <input type="hidden" name="challengeId" value={challenge.id} />
                  <input type="hidden" name="status" value={isActive ? "ended" : "active"} />
                  <button
                    type="submit"
                    disabled={statusPending}
                    className={socialButtonClass({ variant: "soft", size: "md" })}
                  >
                    {isActive ? t.endEarly[lang] : t.reopenChallenge[lang]}
                  </button>
                </form>

                <button
                  type="button"
                  onClick={() => setConfirmDelete((prev) => !prev)}
                  className={socialButtonClass({
                    variant: "ghost",
                    size: "md",
                    className: "border border-line text-brick hover:bg-brick/10 hover:text-brick",
                  })}
                >
                  <Trash width={16} height={16} aria-hidden />
                  <span>{t.deleteChallenge[lang]}</span>
                </button>
              </>
            ) : null}
          </div>
        </div>

        {headerError ? (
          <Alert tone="error" flat className="mt-4">
            {formatCommunityActionError(headerError, lang, "challenge")}
          </Alert>
        ) : null}

        {confirmDelete && isCreator ? (
          <Alert tone="error" flat className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[13px]">
                {lang === "id"
                  ? "Hapus tantangan ini beserta daftar kiriman pesertanya? Karya asli pembuat tetap aman."
                  : "Delete this challenge and its entry list? Creators’ original artworks remain safe."}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className={socialButtonClass({ variant: "soft", size: "sm" })}
                >
                  {lang === "id" ? "Batal" : "Cancel"}
                </button>
                <form action={deleteAction}>
                  <input type="hidden" name="challengeId" value={challenge.id} />
                  <button
                    type="submit"
                    disabled={deletePending}
                    className="inline-flex min-h-9 items-center rounded-[2px] border border-brick bg-brick px-3 text-[13px] font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    {t.deleteChallenge[lang]}
                  </button>
                </form>
              </div>
            </div>
          </Alert>
        ) : null}

        {groupLocked && isActive ? (
          <Alert tone="info" flat className="mt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{t.joinGroupToEnter[lang]}</span>
              {challenge.groupSlug ? (
                <Link
                  href={href(lang, `/groups/${challenge.groupSlug}`)}
                  className="font-semibold text-fg underline underline-offset-4"
                >
                  {challenge.groupName}
                </Link>
              ) : null}
            </div>
          </Alert>
        ) : maxReached && isActive ? (
          <p className="mt-4 text-[13px] text-muted">{t.maxEntriesReached[lang]}</p>
        ) : null}

        {canvasLabel || challenge.themeTag || challenge.paletteConstraint.length > 0 ? (
          <div className="mt-5 grid gap-4 border-t border-line pt-4 sm:grid-cols-3">
            {canvasLabel ? (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t.canvasLabel[lang]}
                </p>
                <p className="mt-1 text-[14px] font-medium text-fg">{canvasLabel}</p>
              </div>
            ) : null}

            {challenge.themeTag ? (
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t.themeLabel[lang]}
                </p>
                <p className="mt-1 text-[14px] font-medium text-fg">#{challenge.themeTag}</p>
              </div>
            ) : null}

            {challenge.paletteConstraint.length > 0 ? (
              <div className="sm:col-span-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-muted">
                  {t.paletteLabel[lang]}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {challenge.paletteConstraint.map((hex) => (
                    <span
                      key={hex}
                      className="inline-flex items-center gap-1.5 border border-line bg-soft px-2 py-1 text-[12px] font-mono text-fg"
                    >
                      <span
                        className="h-3.5 w-3.5 border border-line"
                        style={{ backgroundColor: hex }}
                      />
                      {hex}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="mt-8">
        <div className="flex items-center justify-between gap-2 border-b border-line pb-3">
          <h2 className="text-[18px] font-semibold tracking-tight text-fg">
            {t.entriesHeading[lang]}
          </h2>
          <span className="text-[13px] tabular-nums text-muted">
            {t.entriesCount[lang].replace("{count}", String(entries.length))}
          </span>
        </div>

        {withdrawState && "error" in withdrawState ? (
          <Alert tone="error" flat className="mt-4">
            {formatCommunityActionError(withdrawState.error, lang, "challenge")}
          </Alert>
        ) : null}

        {entries.length === 0 ? (
          <SocialEmptyState
            className="mt-5 rounded-none border border-dashed border-line bg-soft px-4 py-10"
            illustration="peeking"
            title={t.entriesEmptyTitle[lang]}
            description={t.entriesEmptyBody[lang]}
            action={
              isActive ? (
                viewerId ? (
                  <button
                    type="button"
                    disabled={groupLocked || maxReached}
                    onClick={() => setSubmitOpen(true)}
                    className={socialButtonClass({ variant: "brand", size: "md" })}
                  >
                    {t.submitArtworkCta[lang]}
                  </button>
                ) : (
                  <Link
                    href={loginHref(lang, href(lang, `/challenges/${challenge.slug}`))}
                    className={socialButtonClass({ variant: "brand", size: "md" })}
                  >
                    {socialCopy.nav.signIn[lang]}
                  </Link>
                )
              ) : null
            }
          />
        ) : (
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {entries.map((entry) => {
              const canWithdraw = Boolean(viewerId && (viewerId === entry.userId || isCreator))
              return (
                <CreationCard
                  key={entry.id}
                  creation={entry.creation}
                  lang={lang}
                  footer={
                    entry.note || canWithdraw ? (
                      <div className="space-y-2">
                        {entry.note ? (
                          <p className="line-clamp-2 text-[12px] leading-snug text-muted">
                            {entry.note}
                          </p>
                        ) : null}
                        {canWithdraw ? (
                          <form action={withdrawAction}>
                            <input type="hidden" name="entryId" value={entry.id} />
                            <button
                              type="submit"
                              disabled={withdrawPending}
                              className="text-[11px] font-medium text-muted underline-offset-2 hover:text-brick hover:underline"
                            >
                              {withdrawPending ? t.withdrawing[lang] : t.withdraw[lang]}
                            </button>
                          </form>
                        ) : null}
                      </div>
                    ) : undefined
                  }
                />
              )
            })}
          </div>
        )}
      </section>

      <Dialog
        open={submitOpen}
        onClose={() => setSubmitOpen(false)}
        title={t.submitDialogTitle[lang]}
        tone="social"
        size="md"
      >
        <form action={submitAction} className="grid gap-4">
          <input type="hidden" name="challengeId" value={challenge.id} />
          <input type="hidden" name="creationId" value={selectedCreationId} />

          {submitState && "error" in submitState ? (
            <Alert tone="error" flat>
              {formatCommunityActionError(submitState.error, lang, "challenge")}
            </Alert>
          ) : null}

          <p className="text-[13px] text-muted">{t.submitDialogHint[lang]}</p>

          {eligibleWorks.length === 0 ? (
            <div className="border border-dashed border-line bg-soft p-4 text-[13px] text-muted">
              <p>{t.noPublishedArtworks[lang]}</p>
              <Link
                href={createChallengeHref}
                className={cn(socialButtonClass({ variant: "brand", size: "sm" }), "mt-3")}
              >
                {t.drawHereCta[lang]}
              </Link>
            </div>
          ) : (
            <div className="grid max-h-64 grid-cols-2 gap-2 overflow-y-auto border border-line bg-soft p-2 sm:grid-cols-3">
              {eligibleWorks.map((work) => {
                const already = submittedIds.has(work.id)
                const selected = selectedCreationId === work.id
                const presetMatches = challenge.canvasPreset
                  ? challengeMatchesCanvasPreset(challenge.canvasPreset, work.category)
                  : null
                return (
                  <button
                    key={work.id}
                    type="button"
                    disabled={already}
                    onClick={() => setSelectedCreationId(work.id)}
                    className={cn(
                      "flex flex-col border bg-card p-1.5 text-left transition-colors",
                      already
                        ? "cursor-not-allowed border-line opacity-50"
                        : selected
                          ? "border-[#ff4f00] ring-1 ring-[#ff4f00]"
                          : "border-line hover:border-fg/40",
                    )}
                  >
                    <div className="aspect-square w-full overflow-hidden border border-line bg-soft">
                      <PixelArt src={work.coverUrl} alt={work.title} variant="thumb" framed={false} />
                    </div>
                    <p className="mt-1.5 truncate text-[12px] font-medium text-fg">{work.title}</p>
                    {already ? (
                      <p className="text-[10px] font-semibold uppercase text-muted">
                        {t.alreadySubmitted[lang]}
                      </p>
                    ) : presetMatches !== null ? (
                      <p
                        className={cn(
                          "text-[10px] font-medium",
                          presetMatches ? "text-moss" : "text-muted",
                        )}
                      >
                        {presetMatches ? t.presetMatch[lang] : t.presetDifferent[lang]}
                      </p>
                    ) : null}
                  </button>
                )
              })}
            </div>
          )}

          <Textarea
            id="entry-note"
            name="note"
            rows={2}
            maxLength={CHALLENGE_ENTRY_NOTE_MAX}
            label={t.entryNoteLabel[lang]}
            placeholder={t.entryNotePlaceholder[lang]}
          />

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
            <button
              type="button"
              onClick={() => setSubmitOpen(false)}
              className={socialButtonClass({ variant: "ghost", size: "md" })}
            >
              {lang === "id" ? "Batal" : "Cancel"}
            </button>
            <button
              type="submit"
              disabled={submitPending || !selectedCreationId}
              className={socialButtonClass({ variant: "brand", size: "md" })}
            >
              {submitPending ? t.submitting[lang] : t.confirmSubmit[lang]}
            </button>
          </div>
        </form>
      </Dialog>

      {isCreator ? (
        <CreateChallengeDialog
          lang={lang}
          open={editOpen}
          onClose={() => setEditOpen(false)}
          editing={challenge}
        />
      ) : null}
    </div>
  )
}
