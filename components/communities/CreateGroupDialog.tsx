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
  createGroupAction,
  updateGroupAction,
  type CommunityModuleActionState,
} from "@/features/communities/actions"
import type { GroupSummary } from "@/features/communities/queries"
import { creationCategoryLabels } from "@/lib/copy"
import { socialCopy } from "@/lib/copy-social"
import { href, type Lang } from "@/lib/i18n"
import {
  CREATION_CATEGORIES,
  GROUP_DESC_MAX,
  GROUP_NAME_MAX,
  GROUP_RULES_MAX,
  GROUP_VISIBILITIES,
} from "@/lib/site"
import { cn } from "@/lib/utils"
import { GROUP_ACCENTS } from "@/lib/validations/communities"

type Props = {
  lang: Lang
  open: boolean
  onClose: () => void
  editing?: GroupSummary | null
}

export function CreateGroupDialog({ lang, open, onClose, editing = null }: Props) {
  const router = useRouter()
  const t = socialCopy.groups
  const isEdit = Boolean(editing)
  const [prevEditingId, setPrevEditingId] = useState<string | null>(editing?.id ?? null)
  const [accent, setAccent] = useState<string>(editing?.accentColor || GROUP_ACCENTS[0])
  if ((editing?.id ?? null) !== prevEditingId) {
    setPrevEditingId(editing?.id ?? null)
    setAccent(editing?.accentColor || GROUP_ACCENTS[0])
  }

  const [state, action, pending] = useActionState<CommunityModuleActionState, FormData>(
    async (prevState, formData) => {
      const result = await (isEdit ? updateGroupAction : createGroupAction)(prevState, formData)
      if (result && "ok" in result && result.ok) {
        onClose()
        if (result.slug && !isEdit) {
          router.push(href(lang, `/groups/${result.slug}`))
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
      <form action={action} className="grid gap-4">
        {editing ? <input type="hidden" name="groupId" value={editing.id} /> : null}
        <input type="hidden" name="accentColor" value={accent} />

        {state && "error" in state ? (
          <Alert tone="error" flat>
            {formatCommunityActionError(state.error, lang, "group")}
          </Alert>
        ) : null}

        <Input
          id="group-name"
          name="name"
          required
          minLength={3}
          maxLength={GROUP_NAME_MAX}
          defaultValue={editing?.name ?? ""}
          label={t.fieldName[lang]}
          placeholder={t.fieldNamePlaceholder[lang]}
        />

        {!isEdit ? (
          <Input
            id="group-slug"
            name="slug"
            maxLength={40}
            label={t.fieldSlug[lang]}
            hint={t.fieldSlugHint[lang]}
            placeholder="isometric-guild"
          />
        ) : null}

        <Textarea
          id="group-desc"
          name="description"
          rows={3}
          maxLength={GROUP_DESC_MAX}
          defaultValue={editing?.description ?? ""}
          label={t.fieldDescription[lang]}
          placeholder={t.fieldDescriptionPlaceholder[lang]}
        />

        <Textarea
          id="group-rules"
          name="rules"
          rows={2}
          maxLength={GROUP_RULES_MAX}
          defaultValue={editing?.rules ?? ""}
          label={t.fieldRules[lang]}
          placeholder={t.fieldRulesPlaceholder[lang]}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor="group-focus" className="text-[14px] font-semibold text-fg">
              {t.fieldFocus[lang]}
            </label>
            <select
              id="group-focus"
              name="focusCategory"
              defaultValue={editing?.focusCategory ?? ""}
              className="min-h-11 w-full rounded-[2px] border border-line bg-soft px-3 text-[14px] text-fg focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
            >
              <option value="">{t.focusAny[lang]}</option>
              {CREATION_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {creationCategoryLabels[category][lang]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="group-visibility" className="text-[14px] font-semibold text-fg">
              {t.fieldVisibility[lang]}
            </label>
            <select
              id="group-visibility"
              name="visibility"
              defaultValue={editing?.visibility ?? "public"}
              className="min-h-11 w-full rounded-[2px] border border-line bg-soft px-3 text-[14px] text-fg focus-visible:border-accent focus-visible:bg-card focus-visible:outline-none"
            >
              {GROUP_VISIBILITIES.map((vis) => (
                <option key={vis} value={vis}>
                  {vis === "public" ? t.visibilityPublic[lang] : t.visibilityInvite[lang]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-1.5">
          <span className="text-[14px] font-semibold text-fg">{t.fieldAccent[lang]}</span>
          <div className="flex flex-wrap gap-2">
            {GROUP_ACCENTS.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => setAccent(hex)}
                aria-label={hex}
                aria-pressed={accent === hex}
                className={cn(
                  "h-9 w-9 rounded-[2px] border transition-transform active:scale-95",
                  accent === hex
                    ? "border-fg ring-2 ring-fg ring-offset-2 ring-offset-card"
                    : "border-line hover:border-fg/40",
                )}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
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
              ? t.saving[lang]
              : isEdit
                ? t.submitSave[lang]
                : t.submitCreate[lang]}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
