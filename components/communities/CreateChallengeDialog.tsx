"use client"

import { useRouter } from "next/navigation"
import { useActionState, useEffect, useState } from "react"
import { Alert } from "@/components/ui/Alert"
import { Dialog } from "@/components/ui/Dialog"
import { Input } from "@/components/ui/Input"
import { Textarea } from "@/components/ui/Textarea"
import { socialButtonClass } from "@/components/social/socialButton"
import { formatCommunityActionError } from "@/components/communities/CommunityErrors"
import {
  createChallengeAction,
  type CommunityModuleActionState,
} from "@/features/communities/actions"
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
}

export function CreateChallengeDialog({
  lang,
  open,
  onClose,
  groupId = null,
  groupName = null,
}: Props) {
  const router = useRouter()
  const t = socialCopy.challenges
  const [paletteInput, setPaletteInput] = useState("")
  const previewPalette = parsePaletteConstraint(paletteInput)

  const [state, action, pending] = useActionState<CommunityModuleActionState, FormData>(
    createChallengeAction,
    null,
  )

  useEffect(() => {
    if (state && "ok" in state && state.ok) {
      onClose()
      if (state.slug) {
        router.push(href(lang, `/challenges/${state.slug}`))
      } else {
        router.refresh()
      }
    }
  }, [state, lang, onClose, router])

  return (
    <Dialog open={open} onClose={onClose} title={t.createTitle[lang]} tone="social" size="md">
      <form action={action} className="grid gap-4">
        {groupId ? <input type="hidden" name="groupId" value={groupId} /> : null}

        {groupName ? (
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
          label={t.fieldPrompt[lang]}
          placeholder={t.fieldPromptPlaceholder[lang]}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            id="challenge-tag"
            name="themeTag"
            maxLength={24}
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
              defaultValue=""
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
            {pending ? t.creating[lang] : t.submitCreate[lang]}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
