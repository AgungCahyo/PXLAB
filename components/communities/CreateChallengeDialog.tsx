"use client"

import { useRouter } from "next/navigation"
import { useActionState, useState } from "react"
import { Alert } from "@/components/ui/Alert"
import { Dialog } from "@/components/ui/Dialog"
import { Input } from "@/components/ui/Input"
import { Textarea } from "@/components/ui/Textarea"
import { socialButtonClass } from "@/components/social/socialButton"
import { formatCommunityActionError } from "@/components/communities/CommunityErrors"
import {
  createChallengeAction,
  updateChallengeAction,
  type CommunityModuleActionState,
} from "@/features/communities/actions"
import type { ChallengeSummary } from "@/features/communities/queries"
import { creationCategoryLabels } from "@/lib/copy"
import { socialCopy } from "@/lib/copy-social"
import { href, type Lang } from "@/lib/i18n"
import {
  CHALLENGE_PROMPT_MAX,
  CHALLENGE_PROMPT_MIN,
  CHALLENGE_TITLE_MAX,
  CHALLENGE_TITLE_MIN,
  CREATION_CATEGORIES,
} from "@/lib/site"
import { parsePaletteConstraint } from "@/lib/validations/communities"

type Props = {
  lang: Lang
  open: boolean
  onClose: () => void
  groupId?: string | null
  groupName?: string | null
  editing?: ChallengeSummary | null
}

export function CreateChallengeDialog({
  lang,
  open,
  onClose,
  groupId = null,
  groupName = null,
  editing = null,
}: Props) {
  const router = useRouter()
  const t = socialCopy.challenges
  const isEdit = Boolean(editing)

  const initialPalette = editing ? editing.paletteConstraint.join(", ") : ""
  const [prevEditingId, setPrevEditingId] = useState<string | null>(editing?.id ?? null)
  const [paletteInput, setPaletteInput] = useState(initialPalette)
  if ((editing?.id ?? null) !== prevEditingId) {
    setPrevEditingId(editing?.id ?? null)
    setPaletteInput(editing ? editing.paletteConstraint.join(", ") : "")
  }

  const previewPalette = parsePaletteConstraint(paletteInput)

  const [state, action, pending] = useActionState<CommunityModuleActionState, FormData>(
    async (prevState, formData) => {
      const result = await (isEdit ? updateChallengeAction : createChallengeAction)(
        prevState,
        formData,
      )
      if (result && "ok" in result && result.ok) {
        onClose()
        if (result.slug && !isEdit) {
          router.push(href(lang, `/challenges/${result.slug}`))
        } else {
          router.refresh()
        }
      }
      return result
    },
    null,
  )

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isEdit ? t.editTitle[lang] : t.createTitle[lang]}
      tone="social"
      size="md"
    >
      <form key={editing?.id ?? "create"} action={action} className="grid gap-4">
        {editing ? <input type="hidden" name="challengeId" value={editing.id} /> : null}
        {!isEdit && groupId ? <input type="hidden" name="groupId" value={groupId} /> : null}

        {groupName && !isEdit ? (
          <p className="rounded-[2px] border border-line bg-soft px-3 py-2 text-[13px] text-muted">
            {t.hostedInGroup[lang]}: <strong className="text-fg">{groupName}</strong>
          </p>
        ) : null}

        {state && "error" in state ? (
          <Alert tone="error" flat>
            {formatCommunityActionError(state.error, lang, "challenge")}
          </Alert>
        ) : null}

        <Input
          id="challenge-title"
          name="title"
          required
          minLength={CHALLENGE_TITLE_MIN}
          maxLength={CHALLENGE_TITLE_MAX}
          defaultValue={editing?.title ?? ""}
          label={t.fieldTitle[lang]}
          placeholder={t.fieldTitlePlaceholder[lang]}
        />

        <Textarea
          id="challenge-prompt"
          name="prompt"
          required
          rows={3}
          minLength={CHALLENGE_PROMPT_MIN}
          maxLength={CHALLENGE_PROMPT_MAX}
          defaultValue={editing?.prompt ?? ""}
          label={t.fieldPrompt[lang]}
          placeholder={t.fieldPromptPlaceholder[lang]}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            id="challenge-tag"
            name="themeTag"
            maxLength={24}
            defaultValue={editing?.themeTag ?? ""}
            label={t.fieldThemeTag[lang]}
            placeholder={t.fieldThemeTagPlaceholder[lang]}
          />

          <div className="grid gap-1.5">
            <label htmlFor="challenge-canvas" className="text-[14px] font-semibold text-fg">
              {t.fieldCanvasPreset[lang]}
            </label>
            <select
              id="challenge-canvas"
              name="canvasPreset"
              defaultValue={editing?.canvasPreset ?? ""}
              className="min-h-11 w-full rounded-[2px] border border-line bg-soft px-3 text-[14px] text-fg focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
            >
              <option value="">{t.canvasAny[lang]}</option>
              {CREATION_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {creationCategoryLabels[category][lang]}
                </option>
              ))}
            </select>
          </div>

          {isEdit ? (
            <div className="grid gap-1.5">
              <label htmlFor="challenge-extend" className="text-[14px] font-semibold text-fg">
                {t.extendDuration[lang]}
              </label>
              <select
                id="challenge-extend"
                name="extendDays"
                defaultValue="0"
                className="min-h-11 w-full rounded-[2px] border border-line bg-soft px-3 text-[14px] text-fg focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
              >
                <option value="0">{t.noExtend[lang]}</option>
                <option value="3">+{t.duration3d[lang]}</option>
                <option value="7">+{t.duration7d[lang]}</option>
                <option value="14">+{t.duration14d[lang]}</option>
              </select>
            </div>
          ) : (
            <div className="grid gap-1.5">
              <label htmlFor="challenge-duration" className="text-[14px] font-semibold text-fg">
                {t.fieldDuration[lang]}
              </label>
              <select
                id="challenge-duration"
                name="durationDays"
                defaultValue="7"
                className="min-h-11 w-full rounded-[2px] border border-line bg-soft px-3 text-[14px] text-fg focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
              >
                <option value="3">{t.duration3d[lang]}</option>
                <option value="7">{t.duration7d[lang]}</option>
                <option value="14">{t.duration14d[lang]}</option>
                <option value="30">{t.duration30d[lang]}</option>
              </select>
            </div>
          )}
        </div>

        <div className="grid gap-2">
          <Input
            id="challenge-palette"
            name="palette"
            value={paletteInput}
            onChange={(event) => setPaletteInput(event.target.value)}
            label={t.fieldPalette[lang]}
            placeholder={t.fieldPalettePlaceholder[lang]}
          />
          {previewPalette.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {previewPalette.map((hex) => (
                <span
                  key={hex}
                  title={hex}
                  className="inline-flex h-6 w-6 rounded-[2px] border border-line"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
          <button
            type="button"
            onClick={onClose}
            className={socialButtonClass({ variant: "ghost", size: "md" })}
          >
            {lang === "id" ? "Batal" : "Cancel"}
          </button>
          <button
            type="submit"
            disabled={pending}
            className={socialButtonClass({ variant: "brand", size: "md" })}
          >
            {pending
              ? isEdit
                ? t.saving[lang]
                : t.creating[lang]
              : isEdit
                ? t.submitSave[lang]
                : t.submitCreate[lang]}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
