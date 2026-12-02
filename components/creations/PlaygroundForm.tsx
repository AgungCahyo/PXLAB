"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import { DEFAULT_BRUSH_OPTIONS, type BrushOptions } from "@/lib/pixel-brush"
import { useFormStatus } from "react-dom"
import { useRouter } from "next/navigation"
import {
  PixelBoard,
  type PixelBoardHandle,
  type ShapeDraftInfo,
  type Tool,
  type ToolChangeSource,
} from "@/components/canvas/PixelBoard"
import { BrushOptionsPanel } from "@/components/creations/BrushOptionsPanel"
import { ExportDialog } from "@/components/creations/ExportDialog"
import { FillPatternPicker } from "@/components/creations/FillPatternPicker"
import type { PixelFillPattern } from "@/lib/pixel-pattern"
import { nextGroupName, type LayerGroupApi } from "@/components/creations/LayerGroupControls"
import type { PixelGroupStylePatch } from "@/lib/pixel-groups"
import { ColorPicker } from "@/components/creations/ColorPicker"
import { CreationMoreMenu } from "@/components/creations/CreationMoreMenu"
import { DocumentPaletteDialog } from "@/components/creations/DocumentPaletteDialog"
import { ImportPixelArtDialog } from "@/components/creations/ImportPixelArtDialog"
import { CreationTagInput } from "@/components/creations/CreationTagInput"
import { DeleteCreationCopy } from "@/components/creations/DeleteCreationCopy"
import { PixelArt } from "@/components/creations/PixelArt"
import { PixelCat } from "@/components/brand/PixelCat"
import { PxlbMark } from "@/components/layout/PxlbMark"
import { StudioContextMenu } from "@/components/creations/StudioContextMenu"
import { StudioInspector } from "@/components/creations/StudioInspector"
import { StudioMinimap, type StudioMinimapHandle } from "@/components/creations/StudioMinimap"
import { TransformDialog } from "@/components/creations/TransformDialog"
import { Alert } from "@/components/ui/Alert"
import { Button, buttonClassName } from "@/components/ui/Button"
import { Dialog } from "@/components/ui/Dialog"
import { PixelIcon, type PixelIconName } from "@/components/ui/PixelIcon"
import { SizeSlider } from "@/components/ui/SizeSlider"
import {
  createGroupPostAction,
  submitChallengeEntryAction,
} from "@/features/communities/actions"
import {
  deleteCreationAction,
  discardVirginPixelDraftAction,
  updatePixelCreationAction,
  type CreationActionState,
} from "@/features/creations/actions"
import { isVirginPixelDraft } from "@/lib/virgin-draft"
import type { CreationRow } from "@/features/creations/queries"
import {
  clearLocalCreationDraft,
  clearLocalCreationMetadata,
  clearLocalCreationSource,
  readLocalCreationMetadata,
  readLocalCreationSource,
  writeLocalCreationMetadata,
  writeLocalCreationSource,
} from "@/lib/creation-metadata-local"
import { displayTitle, isUnnamedTitle, titleForStorage } from "@/lib/creations"
import { copy } from "../../lib/copy"
import { CornerBusyMark } from "@/components/layout/CornerBusy"
import { beginGlobalBusy, endGlobalBusy } from "@/lib/global-busy"
import { href, type Lang } from "@/lib/i18n"
import { PIXEL_IMPORT_ACCEPT, validateImportFile } from "@/lib/pixel-import"
import {
  buildPixelSourceV2,
  clampFillTolerance,
  createEmptyLayer,
  filledPixelIndices,
  formatPixelSize,
  PIXEL_DOCUMENT_PALETTE_MAX,
  PIXEL_INK,
  canAddLayer,
  PIXEL_PALETTE,
  PIXEL_PAPER,
  normalizePixelHex,
  type PixelBrushSize,
  type PixelSource,
  type PixelSymmetry,
  type PixelZoom,
} from "@/lib/pixel"
import type { PixelGroupInfo, PixelLayerInfo, PixelLayerStylePatch } from "@/components/canvas/PixelBoard"
import type { TextToolState } from "@/components/canvas/text-tool"
import { TextInspector } from "./TextInspector"
import {
  LayerMobileSheet,
  LayerMobileStrip,
  type LayerPanelFeedback,
} from "./LayerPanel"

function inkLayerSource(width: number, height: number): PixelSource {
  const layer = createEmptyLayer(width, height, "Layer 1")
  layer.indices = filledPixelIndices(1, width, height)
  return buildPixelSourceV2([layer], width, height)
}
import {
  CREATION_CAPTION_MAX,
  CREATION_TITLE_MAX,
  PIXEL_PNG_MAX_BYTES,
  PIXEL_SOURCE_MAX_BYTES,
} from "@/lib/site"
import { pixelContentSchema } from "@/lib/validations/creation"
import { cn } from "@/lib/utils"

function PlaygroundDeleteSubmit({ lang }: { lang: Lang }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="primary" disabled={pending} aria-busy={pending || undefined}>
      {pending ? copy.createDeleting[lang] : copy.createDelete[lang]}
    </Button>
  )
}

type SaveStatus = "saved" | "saving" | "unsaved"

/** Debounce browser-local pixel draft writes only — never hits the database. */
const LOCAL_SOURCE_MS = 400

export function PlaygroundForm({
  lang,
  creation,
  initialSource,
  loadBroken,
  remixOf = null,
  challengeContext = null,
  groupContext = null,
}: {
  lang: Lang
  creation: CreationRow
  initialSource: PixelSource | null
  loadBroken: boolean
  remixOf?: { id: string; title: string; authorUsername: string } | null
  challengeContext?: { id: string; slug: string; title: string } | null
  groupContext?: { id: string; slug: string; name: string } | null
}) {
  const header = pixelContentSchema.safeParse(creation.content)
  const width = header.success ? header.data.width : 64
  const height = header.success ? header.data.height : 64
  const stageGround = header.success ? header.data.stage_ground ?? null : null

  const router = useRouter()
  const boardRef = useRef<PixelBoardHandle>(null)
  const minimapRef = useRef<StudioMinimapHandle>(null)
  const desktopRailRef = useRef<HTMLElement | null>(null)
  const mobileToolRowRef = useRef<HTMLDivElement | null>(null)
  const toolButtonRefs = useRef<{
    desktop: Partial<Record<Tool, HTMLButtonElement | null>>
    mobile: Partial<Record<Tool, HTMLButtonElement | null>>
  }>({ desktop: {}, mobile: {} })
  // Shortcuts move focus from anywhere; other changes only follow focus that
  // was already on a tool button. Cleared on consume so renders never repeat it.
  const pendingToolFocusRef = useRef<{ tool: Tool; fromShortcut: boolean } | null>(null)
  const focusPendingTool = useCallback(() => {
    const pending = pendingToolFocusRef.current
    if (!pending) return
    pendingToolFocusRef.current = null

    const active = document.activeElement
    const activeSurface =
      active instanceof HTMLElement && desktopRailRef.current?.contains(active)
        ? "desktop"
        : active instanceof HTMLElement && mobileToolRowRef.current?.contains(active)
          ? "mobile"
          : null
    // Without a shortcut origin, never pull focus away from a swatch, layer or
    // text input. With one, target the visible rail even from the canvas.
    if (!activeSurface && !pending.fromShortcut) return
    const surface =
      activeSurface ??
      (desktopRailRef.current?.getClientRects().length ? "desktop" : "mobile")
    const button = toolButtonRefs.current[surface]?.[pending.tool]
    if (!button || button.getClientRects().length === 0) return
    if (button === document.activeElement) return
    // Rail scrolling stays owned by the existing syncScroll effect.
    button.focus({ preventScroll: true })
  }, [])
  const handleToolChange = (next: Tool, source: ToolChangeSource) => {
    setTool(next)
    const active = document.activeElement
    const onRail =
      active instanceof HTMLElement &&
      Boolean(
        desktopRailRef.current?.contains(active) || mobileToolRowRef.current?.contains(active),
      )
    if (source !== "shortcut" && !onRail) {
      pendingToolFocusRef.current = null
      return
    }
    pendingToolFocusRef.current = { tool: next, fromShortcut: source === "shortcut" }
    // Selecting the already-active tool does not re-render; focus it directly.
    if (next === tool) queueMicrotask(focusPendingTool)
  }
  const [mobilePanel, setMobilePanel] = useState<"options" | "color" | "layers">("color")
  const flightRef = useRef<Promise<void>>(Promise.resolve())
  const editGen = useRef(0)
  const dirtyRef = useRef(false)
  const pendingRef = useRef(false)
  const [preview, setPreview] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [moreOpen, setMoreOpen] = useState(false)
  const [inspectorOpen, setInspectorOpen] = useState(true)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [nameOpen, setNameOpen] = useState(false)
  const [publishName, setPublishName] = useState("")
  const [nameError, setNameError] = useState(false)
  const [publishDoneOpen, setPublishDoneOpen] = useState(false)
  const [contextSubmitting, setContextSubmitting] = useState<"challenge" | "group" | null>(null)
  const [challengeSubmitted, setChallengeSubmitted] = useState(false)
  const [groupShared, setGroupShared] = useState(false)
  const [contextError, setContextError] = useState<string | null>(null)
  const [captionNudgeOpen, setCaptionNudgeOpen] = useState(false)
  const [title, setTitle] = useState(isUnnamedTitle(creation.title) ? "" : creation.title)
  const [caption, setCaption] = useState(creation.caption ?? "")
  const [tags, setTags] = useState<string[]>(creation.tags ?? [])
  const [statusPublished, setStatusPublished] = useState(creation.status === "published")
  const [tool, setTool] = useState<Tool>("pencil")
  const [brushSize, setBrushSize] = useState<PixelBrushSize>(1)
  const [shapeDraft, setShapeDraft] = useState<ShapeDraftInfo>({
    active: false,
    kind: null,
    filled: false,
    mode: "stroke",
    strokeWidth: 1,
    width: 0,
    height: 0,
  })
  const [gridVisible, setGridVisible] = useState(true)
  const [zoom, setZoom] = useState<PixelZoom>("fit")
  const [hasSelection, setHasSelection] = useState(false)
  const [hasClipboard, setHasClipboard] = useState(false)
  const [fillTolerance, setFillTolerance] = useState(0)
  const [fillPattern, setFillPattern] = useState<PixelFillPattern>("solid")
  const [exportOpen, setExportOpen] = useState(false)
  const [transformOpen, setTransformOpen] = useState(false)
  const [brushOptions, setBrushOptions] = useState<BrushOptions>(DEFAULT_BRUSH_OPTIONS)
  const [selectShape, setSelectShape] = useState<"rect" | "ellipse">("rect")
  const [editFlash, setEditFlash] = useState<string | null>(null)
  const editFlashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [rotateHint, setRotateHint] = useState(false)
  const [symmetry, setSymmetry] = useState<PixelSymmetry>("off")
  const [paletteManageOpen, setPaletteManageOpen] = useState(false)
  const [paletteFullAlert, setPaletteFullAlert] = useState(false)
  const [canvasMenu, setCanvasMenu] = useState<{ x: number; y: number } | null>(null)
  const [canvasSizeOpen, setCanvasSizeOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const [boardEpoch, setBoardEpoch] = useState(0)
  const [hoverCell, setHoverCell] = useState<{ x: number; y: number } | null>(null)
  const hoverCellRef = useRef<{ x: number; y: number } | null>(null)
  const hoverRaf = useRef(0)
  const serverPalette = initialSource?.palette?.length
    ? [...initialSource.palette]
    : header.success
      ? [...header.data.palette]
      : [...PIXEL_PALETTE]
  const [color, setColor] = useState(
    serverPalette.find((item) => item !== PIXEL_PAPER) ?? PIXEL_INK,
  )
  const [documentPalette, setDocumentPalette] = useState<string[]>(serverPalette)
  const [boardSource, setBoardSource] = useState<PixelSource | null>(initialSource)
  const [layers, setLayers] = useState<PixelLayerInfo[]>([])
  const [textState, setTextState] = useState<TextToolState>({ selected: null, editing: false })
  const [groups, setGroups] = useState<PixelGroupInfo[]>([])
  const [layerSheetId, setLayerSheetId] = useState<string | null>(null)
  const [layerThumbEpoch, setLayerThumbEpoch] = useState(0)
  const [boardReady, setBoardReady] = useState(false)
  const [history, setHistory] = useState({ canUndo: false, canRedo: false })
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState(false)
  const [busyIntent, setBusyIntent] = useState<"draft" | "publish" | "unpublish" | null>(null)
  const [metadataDirty, setMetadataDirty] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false)
  const [leaveBlockedOpen, setLeaveBlockedOpen] = useState(false)
  const [state, setState] = useState<CreationActionState>(null)
  const [clientError, setClientError] = useState<CreationActionState>(null)
  const [offline, setOffline] = useState(false)
  const [localDraftFailed, setLocalDraftFailed] = useState(false)
  const localSourceTimerRef = useRef<number>(0)
  const leavingRef = useRef(false)
  const leaveDestRef = useRef(href(lang, "/dashboard"))
  const leaveRef = useRef<(dest?: string) => Promise<void>>(async () => undefined)
  const metadataDirtyRef = useRef(false)
  const savedTitleRef = useRef(titleForStorage(isUnnamedTitle(creation.title) ? "" : creation.title))
  const savedCaptionRef = useRef(creation.caption ?? "")
  const savedTagsRef = useRef<string[]>(creation.tags ?? [])
  type PersistOptions = { silent?: boolean; commitMetadata?: boolean }
  dirtyRef.current = dirty
  pendingRef.current = pending
  leavingRef.current = leaving
  metadataDirtyRef.current = metadataDirty

  const published = statusPublished
  const titleRef = useRef(title)
  titleRef.current = title
  const captionRef = useRef(caption)
  captionRef.current = caption
  const tagsRef = useRef(tags)
  tagsRef.current = tags

  const hasUnsavedWork = () =>
    dirtyRef.current || metadataDirtyRef.current || pendingRef.current

  const markCanvasDirty = () => {
    editGen.current += 1
    dirtyRef.current = true
    setDirty(true)
  }

  const touchMetadata = (next?: { title?: string; caption?: string; tags?: string[] }) => {
    const snapshot = {
      title: next?.title ?? titleRef.current,
      caption: next?.caption ?? captionRef.current,
      tags: next?.tags ?? tagsRef.current,
    }
    metadataDirtyRef.current = true
    setMetadataDirty(true)
    writeLocalCreationMetadata(creation.id, snapshot)
  }

  const scheduleLocalSourceDraft = () => {
    markCanvasDirty()
    window.clearTimeout(localSourceTimerRef.current)
    localSourceTimerRef.current = window.setTimeout(() => {
      const board = boardRef.current
      if (!board) return
      void (async () => {
        try {
          const ok = await writeLocalCreationSource(creation.id, board.exportSource())
          setLocalDraftFailed(!ok)
        } catch {
          setLocalDraftFailed(true)
        }
      })()
    }, LOCAL_SOURCE_MS)
  }

  const reportHover = (cell: { x: number; y: number } | null) => {
    hoverCellRef.current = cell
    if (hoverRaf.current) return
    hoverRaf.current = window.requestAnimationFrame(() => {
      hoverRaf.current = 0
      setHoverCell(hoverCellRef.current)
    })
  }

  const discardUnsaved = async () => {
    window.clearTimeout(localSourceTimerRef.current)
    await clearLocalCreationSource(creation.id)
    dirtyRef.current = false
    setDirty(false)
    setLocalDraftFailed(false)
    setBoardSource(
      !initialSource && stageGround === "ink" ? inkLayerSource(width, height) : initialSource,
    )
    setBoardEpoch((value) => value + 1)
    setDiscardOpen(false)
  }

  const commitSavedMetadata = (nextTitle: string, nextCaption: string, nextTags: string[]) => {
    savedTitleRef.current = nextTitle
    savedCaptionRef.current = nextCaption
    savedTagsRef.current = nextTags
    metadataDirtyRef.current = false
    setMetadataDirty(false)
    clearLocalCreationMetadata(creation.id)
  }

  const persist = (intent: "draft" | "publish" | "unpublish", options: PersistOptions = {}) => {
    const silent = options.silent === true
    const commitMetadata = options.commitMetadata === true || intent === "publish" || intent === "unpublish"
    const job = flightRef.current.then(async (): Promise<CreationActionState> => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setOffline(true)
        if (commitMetadata) {
          metadataDirtyRef.current = true
          setMetadataDirty(true)
        } else {
          dirtyRef.current = true
          setDirty(true)
        }
        return null
      }
      if (!silent) setClientError(null)
      setBusyIntent(intent)
      setPending(true)
      pendingRef.current = true
      if (!silent) beginGlobalBusy()
      const savedGen = editGen.current
      try {
        const liveTitle =
          intent === "publish" ? titleRef.current.trim() : titleForStorage(titleRef.current)
        const nextTitle = commitMetadata ? liveTitle : savedTitleRef.current
        const nextCaption = commitMetadata ? captionRef.current : savedCaptionRef.current
        const nextTags = commitMetadata ? tagsRef.current : savedTagsRef.current
        if (intent === "publish" && isUnnamedTitle(nextTitle)) {
          const error = { error: "title_required" as const }
          if (!silent) setClientError(error)
          return error
        }
        const formData = new FormData()
        formData.set("lang", lang)
        formData.set("id", creation.id)
        formData.set("title", nextTitle)
        formData.set("caption", nextCaption)
        formData.set("tags", JSON.stringify(nextTags))
        formData.set("intent", intent)

        if (intent !== "unpublish") {
          const board = boardRef.current
          if (!board) {
            const error = { error: "invalid_input" as const }
            if (!silent) setClientError(error)
            return error
          }
          const source = board.exportSource()
          const sourceJson = JSON.stringify(source)
          if (sourceJson.length > PIXEL_SOURCE_MAX_BYTES) {
            const error = { error: "payload_too_large" as const }
            setClientError(error)
            setDirty(true)
            return error
          }
          let png: Blob
          try {
            png = await board.exportPng()
          } catch {
            const error = { error: "invalid_input" as const }
            if (!silent) setClientError(error)
            return error
          }
          if (png.size > PIXEL_PNG_MAX_BYTES) {
            const error = { error: "payload_too_large" as const }
            setClientError(error)
            setDirty(true)
            return error
          }
          formData.set("source", new File([sourceJson], "source.json", { type: "application/json" }))
          formData.set("cover", new File([png], "cover.png", { type: "image/png" }))
        }

        const result = await updatePixelCreationAction(null, formData)
        setState(result)
        if (result && "error" in result) {
          if (commitMetadata) {
            metadataDirtyRef.current = true
            setMetadataDirty(true)
          }
          dirtyRef.current = true
          setDirty(true)
          if (!silent) setClientError(result)
          return result
        }
        if (result && "ok" in result) {
          if (intent === "publish") setStatusPublished(true)
          if (intent === "unpublish") setStatusPublished(false)
          if (commitMetadata) commitSavedMetadata(nextTitle, nextCaption, [...nextTags])
          if (intent !== "unpublish") {
            window.clearTimeout(localSourceTimerRef.current)
            if (editGen.current === savedGen) {
              dirtyRef.current = false
              setDirty(false)
              void clearLocalCreationSource(creation.id)
            }
          }
        }
        return result
      } catch {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          setOffline(true)
          dirtyRef.current = true
          setDirty(true)
          return null
        }
        const error = { error: "invalid_input" as const }
        dirtyRef.current = true
        setDirty(true)
        if (!silent) setClientError(error)
        return error
      } finally {
        pendingRef.current = false
        setPending(false)
        setBusyIntent(null)
        if (!silent) endGlobalBusy()
      }
    })
    flightRef.current = job.then(
      () => undefined,
      () => undefined,
    )
    return job
  }

  /** Explicit save only — no server autosave for pixels or metadata. */
  const saveExplicit = () => persist("draft", { commitMetadata: true })

  const discardVirginIfNeeded = async () => {
    if (!isVirginPixelDraft(creation)) return
    await clearLocalCreationDraft(creation.id)
    try {
      await discardVirginPixelDraftAction(creation.id, lang)
    } catch {
      /* navigation still proceeds; orphan draft can be deleted manually */
    }
  }

  const leave = async (dest = href(lang, "/dashboard")) => {
    leaveDestRef.current = dest
    window.clearTimeout(localSourceTimerRef.current)
    if (!hasUnsavedWork()) {
      setLeaving(true)
      leavingRef.current = true
      await discardVirginIfNeeded()
      setLeaving(false)
      leavingRef.current = false
      router.push(dest)
      return
    }
    setLeaveConfirmOpen(true)
  }
  leaveRef.current = leave

  const leaveSaveAndGo = async () => {
    setLeaveConfirmOpen(false)
    setLeaving(true)
    leavingRef.current = true
    const gen = editGen.current
    const result = await persist("draft", { commitMetadata: true })
    if (!result || "error" in result || editGen.current !== gen) {
      setLeaving(false)
      leavingRef.current = false
      setLeaveBlockedOpen(true)
      return
    }
    setLeaving(false)
    leavingRef.current = false
    router.push(leaveDestRef.current)
  }

  const leaveWithoutSaving = () => {
    dirtyRef.current = false
    setDirty(false)
    metadataDirtyRef.current = false
    setMetadataDirty(false)
    window.clearTimeout(localSourceTimerRef.current)
    void clearLocalCreationDraft(creation.id)
    setLeaveConfirmOpen(false)
    setLeaveBlockedOpen(false)
    setLeaving(true)
    leavingRef.current = true
    void discardVirginIfNeeded().finally(() => {
      setLeaving(false)
      leavingRef.current = false
      router.push(leaveDestRef.current)
    })
  }

  const retryLeave = () => {
    setLeaveBlockedOpen(false)
    void leaveSaveAndGo()
  }

  const runPublish = () => {
    void persist("publish", { commitMetadata: true }).then((result) => {
      if (result && "ok" in result && result.published) setPublishDoneOpen(true)
    })
  }

  const continuePublishAfterTitle = () => {
    if (!captionRef.current.trim()) {
      setCaptionNudgeOpen(true)
      return
    }
    runPublish()
  }

  const requestPublish = () => {
    if (!titleRef.current.trim() || isUnnamedTitle(titleRef.current)) {
      setPublishName("")
      setNameError(false)
      setNameOpen(true)
      return
    }
    continuePublishAfterTitle()
  }

  const confirmNameAndPublish = () => {
    const name = publishName.trim()
    if (!name || isUnnamedTitle(name)) {
      setNameError(true)
      return
    }
    setTitle(name)
    titleRef.current = name
    touchMetadata({ title: name })
    setNameOpen(false)
    continuePublishAfterTitle()
  }

  useEffect(() => {
    let cancelled = false
    const localMeta = readLocalCreationMetadata(creation.id)
    if (localMeta) {
      setCaption(localMeta.caption)
      setTags(localMeta.tags)
      captionRef.current = localMeta.caption
      tagsRef.current = localMeta.tags
      metadataDirtyRef.current = true
      setMetadataDirty(true)
    }

    void (async () => {
      const localSource = await readLocalCreationSource(creation.id)
      if (cancelled) return
      if (localSource && localSource.width === width && localSource.height === height) {
        setBoardSource(localSource)
        if (localSource.palette?.length) {
          setDocumentPalette([...localSource.palette])
          setColor(localSource.palette.find((item) => item !== PIXEL_PAPER) ?? PIXEL_INK)
        }
        dirtyRef.current = true
        setDirty(true)
      } else if (!initialSource && stageGround === "ink") {
        setBoardSource(inkLayerSource(width, height))
      } else {
        setBoardSource(initialSource)
      }
      setBoardReady(true)
    })()

    return () => {
      cancelled = true
    }
  }, [creation.id, height, initialSource, stageGround, width])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedWork()) return
      event.preventDefault()
      event.returnValue = ""
    }
    const showOffline = () => setOffline(true)
    const resume = () => setOffline(false)
    const guardChromeNav = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const target = event.target
      if (!(target instanceof Element)) return
      const anchor = target.closest("a[href]")
      if (!(anchor instanceof HTMLAnchorElement)) return
      if (!anchor.closest("header.fixed") && !anchor.closest(".app-tabbar")) return
      let url: URL
      try {
        url = new URL(anchor.href, window.location.href)
      } catch {
        return
      }
      if (url.origin !== window.location.origin) return
      const next = `${url.pathname}${url.search}${url.hash}`
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`
      if (next === current) return
      // Swallow only chrome links that would navigate while a save/discard is
      // in flight; every other click must stay interactive.
      if (!leavingRef.current && !hasUnsavedWork()) return
      event.preventDefault()
      event.stopPropagation()
      if (leavingRef.current) return
      void leaveRef.current(next)
    }
    if (typeof navigator !== "undefined") setOffline(!navigator.onLine)
    window.addEventListener("beforeunload", warn)
    window.addEventListener("offline", showOffline)
    window.addEventListener("online", resume)
    document.addEventListener("click", guardChromeNav, true)
    return () => {
      window.clearTimeout(localSourceTimerRef.current)
      window.cancelAnimationFrame(hoverRaf.current)
      window.removeEventListener("beforeunload", warn)
      window.removeEventListener("offline", showOffline)
      window.removeEventListener("online", resume)
      document.removeEventListener("click", guardChromeNav, true)
    }
  }, [])

  const getExportDocument = useCallback(() => boardRef.current?.getExportDocument() ?? null, [])
  const getSelectionBounds = useCallback(() => boardRef.current?.getSelectionBounds() ?? null, [])

  const getNativePng = useCallback(async () => {
    const board = boardRef.current
    if (!board) throw new Error("board")
    return board.exportPng()
  }, [])

  const togglePreview = async () => {
    if (preview) {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      setPreviewUrl(null)
      setPreview(false)
      return
    }
    try {
      const png = await getNativePng()
      setPreviewUrl(URL.createObjectURL(png))
      setPreview(true)
    } catch {
      setClientError({ error: "invalid_input" })
    }
  }

  const errorState = clientError && "error" in clientError ? clientError : state && "error" in state ? state : null
  const saveStatus: SaveStatus = pending
    ? "saving"
    : dirty || metadataDirty || (state && "error" in state)
      ? "unsaved"
      : "saved"
  const saveLabel =
    saveStatus === "saving"
      ? copy.pixelSaving[lang]
      : saveStatus === "unsaved"
        ? copy.pixelUnsaved[lang]
        : copy.pixelSavedJustNow[lang]
  const saveButtonLabel = published ? copy.createSaveChanges[lang] : copy.createSaveDraft[lang]

  const zoomLabel = zoom === "fit" ? copy.pixelFit[lang] : `${Math.round(Number(zoom) * 10) / 10}×`
  const toolLabels: Record<Tool, string> = {
    pencil: copy.pixelSquareBrush[lang],
    circle: copy.pixelCircleBrush[lang],
    fill: copy.pixelFill[lang],
    polygon: copy.pixelPolygon[lang],
    line: copy.pixelLine[lang],
    rect: copy.pixelRect[lang],
    ellipse: copy.pixelEllipse[lang],
    bezier: copy.pixelBezier[lang],
    eraser: copy.pixelEraser[lang],
    eyedropper: copy.pixelEyedropper[lang],
    pan: copy.pixelMove[lang],
    text: copy.pixelTextTool[lang],
    gradient: copy.pixelGradient[lang],
    select: copy.pixelSelectBox[lang],
    selectContiguous: copy.pixelSelectContiguous[lang],
    selectColor: copy.pixelSelectColor[lang],
    lasso: copy.pixelSelectLasso[lang],
    selectPolygon: copy.pixelSelectPolygon[lang],
  }
  const toolLabel = toolLabels[tool]
  const toolIcons: Record<Tool, PixelIconName> = {
    pencil: "square",
    circle: "circle",
    fill: "fill",
    polygon: "polygon",
    line: "line",
    rect: "rect",
    ellipse: "ellipse",
    bezier: "bezier",
    eraser: "eraser",
    eyedropper: "eyedropper",
    pan: "pan",
    text: "text",
    gradient: "gradient",
    select: "select",
    selectContiguous: "wand",
    selectColor: "colorSelect",
    lasso: "lasso",
    selectPolygon: "polygonSelect",
  }
  const fillPatternPanel = <FillPatternPicker lang={lang} value={fillPattern} onChange={setFillPattern} />
  const brushPanel = (
    <BrushOptionsPanel
      lang={lang}
      options={brushOptions}
      onChange={setBrushOptions}
      onTipFromSelection={() => boardRef.current?.getBrushTip("selection") ?? null}
      onTipFromClipboard={() => boardRef.current?.getBrushTip("clipboard") ?? null}
    />
  )
  const showShapeOptions =
    tool === "rect" || tool === "ellipse" || tool === "bezier" || tool === "polygon"
  const showBrushControls =
    tool === "pencil" ||
    tool === "circle" ||
    tool === "eraser" ||
    tool === "line" ||
    tool === "bezier" ||
    showShapeOptions
  const showSymmetryControls = tool === "pencil" || tool === "circle" || tool === "eraser"
  const mobileBrushId = useId()
  const fillToleranceId = useId()
  const symmetryModes: PixelSymmetry[] = ["off", "x", "y", "xy"]
  const symmetryModeLabel =
    symmetry === "x"
      ? copy.pixelSymmetryX[lang]
      : symmetry === "y"
        ? copy.pixelSymmetryY[lang]
        : symmetry === "xy"
          ? copy.pixelSymmetryXY[lang]
          : copy.pixelSymmetryOff[lang]
  const symmetryTitle = `${copy.pixelSymmetry[lang]}: ${symmetryModeLabel}`
  const cycleSymmetry = () => {
    const index = symmetryModes.indexOf(symmetry)
    setSymmetry(symmetryModes[(index + 1) % symmetryModes.length]!)
  }
  const renderSymmetryButton = () =>
    showSymmetryControls ? (
      <button
        type="button"
        aria-label={symmetryTitle}
        title={symmetryTitle}
        aria-pressed={symmetry !== "off"}
        onClick={cycleSymmetry}
        className={cn(
          "studio-hit",
          symmetry !== "off" ? "s-btn-pressed border-transparent" : "s-btn border-transparent",
        )}
      >
        <PixelIcon name="flip" />
      </button>
    ) : null

  const toolDivider = (
    <div className="editor-tool-divider hidden shrink-0 md:block s-divider" aria-hidden="true" />
  )
  const toolDividerMobile = (
    <div
      className="editor-tool-divider mx-0.5 h-7 w-px shrink-0 s-divider md:hidden"
      aria-hidden="true"
    />
  )

  const renderToolButtons = (surface: "desktop" | "mobile") => {
    const toolButton = (value: Tool, icon: PixelIconName, label: string, shortcut: string) => {
      const titled = copy.pixelToolWithShortcut[lang]
        .replace("{label}", label)
        .replace("{key}", shortcut)
      const isActive = tool === value
      return (
        <button
          key={`${surface}-${value}`}
          ref={(el) => {
            toolButtonRefs.current[surface][value] = el
          }}
          type="button"
          data-tool={value}
          aria-label={titled}
          title={titled}
          aria-pressed={isActive}
          onClick={() => handleToolChange(value, "programmatic")}
          className={cn(
            "studio-hit",
            isActive
              ? "s-btn-pressed border-transparent"
              : "s-btn border-transparent",
          )}
        >
          <PixelIcon name={icon} />
        </button>
      )
    }

    return (
      <>
        {toolButton("pencil", "square", copy.pixelSquareBrush[lang], "B")}
        {toolButton("circle", "circle", copy.pixelCircleBrush[lang], "C")}
        {toolButton("eraser", "eraser", copy.pixelEraser[lang], "E")}
        {toolButton("text", "text", copy.pixelTextTool[lang], "T")}
        {toolDivider}
        {toolDividerMobile}
        {toolButton("line", "line", copy.pixelLine[lang], "L")}
        {toolButton("rect", "rect", copy.pixelRect[lang], "U")}
        {toolButton("ellipse", "ellipse", copy.pixelEllipse[lang], "O")}
        {toolButton("polygon", "polygon", copy.pixelPolygon[lang], "P")}
        {toolButton("bezier", "bezier", copy.pixelBezier[lang], "Q")}
        {toolDivider}
        {toolDividerMobile}
        {toolButton("fill", "fill", copy.pixelFill[lang], "G")}
        {toolButton("gradient", "gradient", copy.pixelGradient[lang], "N")}
        {toolButton("eyedropper", "eyedropper", copy.pixelEyedropper[lang], "I")}
        {toolDivider}
        {toolDividerMobile}
        {toolButton("select", "select", copy.pixelSelectBox[lang], "V")}
        {toolButton("selectContiguous", "wand", copy.pixelSelectContiguous[lang], "W")}
        {toolButton("selectColor", "colorSelect", copy.pixelSelectColor[lang], "K")}
        {toolButton("lasso", "lasso", copy.pixelSelectLasso[lang], "S")}
        {toolButton("selectPolygon", "polygonSelect", copy.pixelSelectPolygon[lang], "Y")}
        {toolButton("pan", "pan", copy.pixelMove[lang], "H")}
      </>
    )
  }

  useEffect(() => {
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    const behavior: ScrollBehavior = reducedMotion ? "auto" : "smooth"
    const pad = 6

    const syncScroll = (container: HTMLElement | null, btn: HTMLButtonElement | null | undefined) => {
      if (!container || !btn) return
      if (container.clientWidth === 0 && container.clientHeight === 0) return
      const cRect = container.getBoundingClientRect()
      const bRect = btn.getBoundingClientRect()

      let nextTop = container.scrollTop
      let nextLeft = container.scrollLeft
      let changed = false

      if (container.scrollHeight > container.clientHeight) {
        if (bRect.top < cRect.top) {
          nextTop += bRect.top - cRect.top - pad
          changed = true
        } else if (bRect.bottom > cRect.bottom) {
          nextTop += bRect.bottom - cRect.bottom + pad
          changed = true
        }
      }

      if (container.scrollWidth > container.clientWidth) {
        if (bRect.left < cRect.left) {
          nextLeft += bRect.left - cRect.left - pad
          changed = true
        } else if (bRect.right > cRect.right) {
          nextLeft += bRect.right - cRect.right + pad
          changed = true
        }
      }

      if (changed) {
        container.scrollTo({ top: Math.max(0, nextTop), left: Math.max(0, nextLeft), behavior })
      }
    }

    syncScroll(desktopRailRef.current, toolButtonRefs.current.desktop[tool])
    syncScroll(mobileToolRowRef.current, toolButtonRefs.current.mobile[tool])
    focusPendingTool()
  }, [tool, focusPendingTool])

  const sizeLabel = showShapeOptions
    ? copy.pixelStrokeWidth[lang]
    : copy.pixelBrushSize[lang]
  const brushSelect = (fieldId: string) =>
    showBrushControls ? (
      <SizeSlider
        id={fieldId}
        label={sizeLabel}
        value={brushSize}
        onChange={(size) => {
          setBrushSize(size)
          if (shapeDraft.active) boardRef.current?.updateShapeDraft({ strokeWidth: size })
        }}
        className="min-w-0 flex-1 basis-[10rem]"
      />
    ) : null

  const shapeMobileOptions = showShapeOptions ? (
    <div className="studio-row w-full flex-wrap">
      {tool === "bezier" || tool === "polygon" ? (
        <>
          <button
            type="button"
            className={cn(
              "studio-hit",
              shapeDraft.mode === "stroke"
                ? "s-btn-pressed border-transparent"
                : "s-btn border-transparent",
            )}
            aria-label={copy.pixelShapeStroke[lang]}
            title={copy.pixelShapeStroke[lang]}
            aria-pressed={shapeDraft.mode === "stroke"}
            onClick={() => boardRef.current?.updateShapeDraft({ mode: "stroke" })}
          >
            <PixelIcon name="shapeStroke" />
          </button>
          <button
            type="button"
            className={cn(
              "studio-hit",
              shapeDraft.mode === "fill"
                ? "s-btn-pressed border-transparent"
                : "s-btn border-transparent",
            )}
            aria-label={copy.pixelShapeFill[lang]}
            title={copy.pixelShapeFill[lang]}
            aria-pressed={shapeDraft.mode === "fill"}
            onClick={() => boardRef.current?.updateShapeDraft({ mode: "fill" })}
          >
            <PixelIcon name="shapeFill" />
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className={cn(
              "studio-hit",
              !shapeDraft.filled
                ? "s-btn-pressed border-transparent"
                : "s-btn border-transparent",
            )}
            aria-label={copy.pixelShapeOutline[lang]}
            title={copy.pixelShapeOutline[lang]}
            aria-pressed={!shapeDraft.filled}
            onClick={() => boardRef.current?.updateShapeDraft({ filled: false })}
          >
            <PixelIcon name="shapeStroke" />
          </button>
          <button
            type="button"
            className={cn(
              "studio-hit",
              shapeDraft.filled
                ? "s-btn-pressed border-transparent"
                : "s-btn border-transparent",
            )}
            aria-label={copy.pixelShapeFilled[lang]}
            title={copy.pixelShapeFilled[lang]}
            aria-pressed={shapeDraft.filled}
            onClick={() => boardRef.current?.updateShapeDraft({ filled: true })}
          >
            <PixelIcon name="shapeFill" />
          </button>
          <input
            type="number"
            min={1}
            value={shapeDraft.width || 1}
            aria-label={copy.pixelShapeWidth[lang]}
            title={copy.pixelShapeWidth[lang]}
            placeholder="W"
            onChange={(event) =>
              boardRef.current?.updateShapeDraft({
                width: Math.max(1, Math.round(Number(event.target.value) || 1)),
              })
            }
            className="studio-control w-14 rounded-[2px] border border-[var(--studio-border-color)] bg-[var(--studio-surface-2)] px-1 text-center text-[12px] text-[var(--studio-fg)]"
          />
          <input
            type="number"
            min={1}
            value={shapeDraft.height || 1}
            aria-label={copy.pixelShapeHeight[lang]}
            title={copy.pixelShapeHeight[lang]}
            placeholder="H"
            onChange={(event) =>
              boardRef.current?.updateShapeDraft({
                height: Math.max(1, Math.round(Number(event.target.value) || 1)),
              })
            }
            className="studio-control w-14 rounded-[2px] border border-[var(--studio-border-color)] bg-[var(--studio-surface-2)] px-1 text-center text-[12px] text-[var(--studio-fg)]"
          />
        </>
      )}
      {shapeDraft.active ? (
        <>
          <button
            type="button"
            className="studio-hit s-btn-pressed border-transparent"
            aria-label={copy.pixelShapeApply[lang]}
            title={copy.pixelShapeApply[lang]}
            onClick={() => boardRef.current?.applyShapeDraft()}
          >
            <PixelIcon name="apply" />
          </button>
          <button
            type="button"
            className="studio-hit s-btn border-transparent"
            aria-label={copy.pixelShapeCancel[lang]}
            title={copy.pixelShapeCancel[lang]}
            onClick={() => boardRef.current?.cancelShapeDraft()}
          >
            <PixelIcon name="close" />
          </button>
        </>
      ) : null}
    </div>
  ) : null

  const paletteRow = (
    <div className="studio-row">
      <div
        className="studio-row min-w-0 flex-1 overflow-x-auto pb-0.5"
        role="radiogroup"
        aria-label={copy.pixelColor[lang]}
      >
        {documentPalette
          .filter((swatch) => swatch !== PIXEL_PAPER)
          .map((swatch) => (
            <button
              key={swatch}
              type="button"
              role="radio"
              aria-checked={color === swatch}
              aria-label={`${copy.pixelColor[lang]} ${swatch}`}
              onClick={() => {
                setColor(swatch)
                if (tool === "eraser") handleToolChange("pencil", "programmatic")
              }}
              className={cn(
                "pixel-swatch studio-hit rounded-[2px] border",
                color === swatch ? "border-white ring-2 ring-[var(--studio-accent)]" : "border-white/15",
              )}
              style={{ backgroundColor: swatch }}
            />
          ))}
      </div>
      <button
        type="button"
        aria-label={copy.pixelPaletteMore[lang]}
        onClick={() => {
          setPaletteFullAlert(false)
          setPaletteOpen(true)
        }}
        className="studio-hit s-btn border-transparent"
      >
        <PixelIcon name="palette" />
      </button>
    </div>
  )

  const renderZoomWell = () => (
    <div
      className="studio-row shrink-0"
      role="toolbar"
      aria-label={copy.pixelViewControls[lang]}
    >
      <button
        type="button"
        aria-label={copy.pixelZoomOut[lang]}
        title={copy.pixelZoomOut[lang]}
        onClick={() => boardRef.current?.zoomBy(-1)}
        className="studio-hit s-btn border-transparent"
      >
        <PixelIcon name="zoomOut" />
      </button>
      <button
        type="button"
        className="studio-control min-w-[2.5rem] px-1 text-center text-[length:var(--studio-meta,0.75rem)] font-medium md:min-w-[3.25rem] md:text-[13px] s-btn border-transparent"
        style={{ color: "var(--studio-fg-muted)" }}
        aria-label={`${copy.pixelFit[lang]}: ${zoomLabel}`}
        title={zoomLabel}
        onClick={() => boardRef.current?.fit()}
      >
        {zoomLabel}
      </button>
      <button
        type="button"
        aria-label={copy.pixelZoomIn[lang]}
        title={copy.pixelZoomIn[lang]}
        onClick={() => boardRef.current?.zoomBy(1)}
        className="studio-hit s-btn border-transparent"
      >
        <PixelIcon name="zoomIn" />
      </button>
    </div>
  )

  const renderHistoryButtons = () => (
    <>
      <button
        type="button"
        aria-label={copy.pixelGridToggle[lang]}
        title={copy.pixelGridToggle[lang]}
        aria-pressed={gridVisible}
        onClick={() => setGridVisible((value) => !value)}
        className={cn(
          "studio-hit",
          gridVisible ? "s-btn-active border-transparent" : "s-btn border-transparent",
        )}
      >
        <PixelIcon name="grid" />
      </button>
      <div className="mx-0.5 h-5 w-px shrink-0" style={{ background: "var(--studio-border-color, rgba(255,255,255,0.08))" }} aria-hidden="true" />
      <button
        type="button"
        aria-label={copy.pixelUndo[lang]}
        title={`${copy.pixelUndo[lang]} (Ctrl+Z)`}
        disabled={!history.canUndo}
        onClick={() => boardRef.current?.undo()}
        className="studio-hit s-btn border-transparent disabled:opacity-35"
      >
        <PixelIcon name="undo" />
      </button>
      <button
        type="button"
        aria-label={copy.pixelRedo[lang]}
        title={`${copy.pixelRedo[lang]} (Ctrl+Y)`}
        disabled={!history.canRedo}
        onClick={() => boardRef.current?.redo()}
        className="studio-hit s-btn border-transparent disabled:opacity-35"
      >
        <PixelIcon name="redo" />
      </button>
    </>
  )

  const renderStatusBar = (surface: "desktop" | "mobile") =>
    preview ? null : (
      <div
        className="editor-status flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1 text-[length:var(--studio-meta,0.75rem)]"
        role="status"
        aria-label={copy.pixelStatusBar[lang]}
        style={{
          background: "var(--studio-surface, #1a1829)",
          borderTop: "1px solid var(--studio-border-color, rgba(255,255,255,0.08))",
          color: "var(--studio-fg-muted, rgba(232,227,248,0.5))",
        }}
      >
        <span className="font-mono tabular-nums" title={hoverCell ? undefined : copy.pixelCursorNone[lang]}>
          {hoverCell ? `${hoverCell.x},${hoverCell.y}` : "—"}
        </span>
        <span aria-hidden="true" style={{ color: "var(--studio-fg-dim, rgba(232,227,248,0.3))" }}>·</span>
        <span className="inline-flex items-center gap-1.5" title={`${toolLabel} ${color}`}>
          <PixelIcon name={toolIcons[tool]} className="text-[#e8e3f8]" />
          {surface === "mobile" || !inspectorOpen ? (
            <span
              className="inline-block h-3 w-3 rounded-sm border"
              style={{ backgroundColor: color, borderColor: "var(--studio-border-color, rgba(255,255,255,0.08))" }}
              aria-hidden="true"
            />
          ) : null}
          <span className="sr-only">{`${toolLabel} ${color}`}</span>
        </span>
        {surface === "mobile" ? (
          <>
            <span aria-hidden="true" style={{ color: "var(--studio-fg-dim)" }}>·</span>
            <span
              className={cn(
                "inline-flex items-center gap-1",
                saveStatus === "unsaved" ? "text-rose-400" : "",
              )}
              style={saveStatus !== "unsaved" ? { color: "var(--studio-fg-muted)" } : {}}
              title={saveLabel}
              role="status"
              aria-live="polite"
            >
              <PixelIcon
                name={saveStatus === "saving" ? "save" : saveStatus === "unsaved" ? "clear" : "apply"}
              />
              <span>{saveLabel}</span>
            </span>
          </>
        ) : null}
        {editFlash ? (
          <>
            <span aria-hidden="true" style={{ color: "var(--studio-fg-dim)" }}>·</span>
            <span style={{ color: "var(--studio-fg)" }}>{editFlash}</span>
          </>
        ) : null}
      </div>
    )

  const flashEdit = (message: string) => {
    if (editFlashTimer.current) clearTimeout(editFlashTimer.current)
    setEditFlash(message)
    editFlashTimer.current = setTimeout(() => {
      setEditFlash(null)
      editFlashTimer.current = null
    }, 1600)
  }

  const selectionActions = hasSelection || hasClipboard ? (
    <div className="studio-row w-full flex-wrap">
      {hasSelection ? (
        <>
          <button
            type="button"
            className="studio-hit s-btn border-transparent"
            aria-label={copy.pixelCopy[lang]}
            title={copy.pixelCopy[lang]}
            onClick={() => boardRef.current?.copySelection()}
          >
            <PixelIcon name="copy" />
          </button>
          <button
            type="button"
            className="studio-hit s-btn border-transparent"
            aria-label={copy.pixelCut[lang]}
            title={copy.pixelCut[lang]}
            onClick={() => boardRef.current?.cutSelection()}
          >
            <PixelIcon name="cut" />
          </button>
          <button
            type="button"
            className="studio-hit s-btn border-transparent"
            aria-label={copy.pixelRotate90[lang]}
            title={copy.pixelRotate90[lang]}
            onClick={() => boardRef.current?.rotateSelection(90)}
          >
            <PixelIcon name="rotate" />
          </button>
        </>
      ) : null}
      <button
        type="button"
        className="studio-hit s-btn border-transparent disabled:opacity-35"
        aria-label={copy.pixelPaste[lang]}
        title={copy.pixelPaste[lang]}
        disabled={!hasClipboard}
        onClick={() => boardRef.current?.pasteClipboard()}
      >
        <PixelIcon name="paste" />
      </button>
      {hasSelection ? (
        <button
          type="button"
          className="studio-hit s-btn border-transparent"
          aria-label={copy.pixelDeleteSelection[lang]}
          title={copy.pixelDeleteSelection[lang]}
          onClick={() => boardRef.current?.deleteSelection()}
        >
          <PixelIcon name="trash" />
        </button>
      ) : null}
      {hasSelection ? (
        <>
          <button
            type="button"
            className="studio-control s-btn inline-flex items-center border-transparent px-2.5 text-[12px] font-medium"
            onClick={() => boardRef.current?.invertSelection()}
          >
            {copy.pixelSelectInvert[lang]}
          </button>
          <button
            type="button"
            className="studio-control s-btn inline-flex items-center border-transparent px-2.5 text-[12px] font-medium"
            onClick={() => boardRef.current?.expandSelection()}
          >
            {copy.pixelSelectExpand[lang]}
          </button>
          <button
            type="button"
            className="studio-control s-btn inline-flex items-center border-transparent px-2.5 text-[12px] font-medium"
            onClick={() => boardRef.current?.contractSelection()}
          >
            {copy.pixelSelectContract[lang]}
          </button>
        </>
      ) : null}
    </div>
  ) : null

  const flashLayer = useCallback(
    (kind: LayerPanelFeedback) => {
      const messages: Record<LayerPanelFeedback, string> = {
        added: copy.pixelLayerAdded[lang],
        deleted: copy.pixelLayerDeleted[lang],
        duplicated: copy.pixelLayerDuplicated[lang],
        merged: copy.pixelLayerMerged[lang],
        grouped: copy.pixelGroupCreated[lang],
        reordered: copy.pixelLayerReordered[lang],
        active: copy.pixelLayerActive[lang],
        locked: copy.pixelLayerLockedFlash[lang],
        max: copy.pixelLayerMax[lang],
      }
      flashEdit(messages[kind])
    },
    [lang],
  )

  const beginImportFile = useCallback(
    (file: File | null | undefined) => {
      if (!file) return
      if (!canAddLayer(layers)) {
        flashEdit(copy.pixelImportLayerLimit[lang])
        return
      }
      const invalid = validateImportFile(file)
      if (invalid === "type") {
        flashEdit(copy.pixelImportBadType[lang])
        return
      }
      if (invalid === "too_large") {
        flashEdit(copy.pixelImportTooLarge[lang])
        return
      }
      if (invalid) {
        flashEdit(copy.pixelImportFailed[lang])
        return
      }
      setImportFile(file)
      setImportOpen(true)
      setMoreOpen(false)
    },
    [flashEdit, lang, layers.length],
  )

  const getLayerThumbnail = useCallback(
    (id: string) => boardRef.current?.getLayerThumbnail(id, 40) ?? null,
    [],
  )

  const layerApi = {
    getThumbnail: getLayerThumbnail,
    onAdd: () => boardRef.current?.addLayer() ?? false,
    onDelete: (id: string) => boardRef.current?.deleteLayer(id) ?? false,
    onDuplicate: (id: string) => boardRef.current?.duplicateLayer(id) ?? false,
    onMergeDown: (id: string) => boardRef.current?.mergeDown(id) ?? false,
    onMergeVisible: () => boardRef.current?.mergeVisible() ?? false,
    onActive: (id: string) => boardRef.current?.setActiveLayer(id) ?? false,
    onVisible: (id: string, visible: boolean) =>
      boardRef.current?.setLayerVisible(id, visible) ?? false,
    onLocked: (id: string, locked: boolean) => boardRef.current?.setLayerLocked(id, locked) ?? false,
    onRename: (id: string, name: string) => boardRef.current?.renameLayer(id, name) ?? false,
    onMove: (id: string, toStackIndex: number) => boardRef.current?.moveLayer(id, toStackIndex) ?? false,
    onStyle: (id: string, patch: PixelLayerStylePatch) => boardRef.current?.setLayerStyle(id, patch) ?? false,
    onEditText: (id: string) => boardRef.current?.editText(id) ?? false,
    onRasterize: (id: string) => boardRef.current?.rasterizeText(id) ?? false,
    groupApi: {
      groups,
      onCreate: (layerIds: string[], name?: string) =>
        boardRef.current?.createGroupFromLayers(layerIds, name) != null,
      onAssign: (layerId: string, groupId: string) => boardRef.current?.assignLayerToGroup(layerId, groupId) ?? false,
      onRemove: (layerId: string) => boardRef.current?.removeLayerFromGroup(layerId) ?? false,
      onUngroup: (groupId: string) => boardRef.current?.ungroup(groupId) ?? false,
      onStyle: (groupId: string, patch: PixelGroupStylePatch) => boardRef.current?.setGroupStyle(groupId, patch) ?? false,
      onMove: (groupId: string, direction: 1 | -1) => boardRef.current?.moveGroup(groupId, direction) ?? false,
    } satisfies LayerGroupApi,
    onFeedback: flashLayer,
  }

  const typographyPanel = textState.selected ? (
    <TextInspector
      lang={lang}
      text={textState.selected}
      palette={documentPalette}
      onChange={(patch, key) => boardRef.current?.updateText(patch, key)}
    />
  ) : null

  const layerActions =
    layers.length > 0 ? (
      <LayerMobileStrip
        lang={lang}
        layers={layers}
        thumbEpoch={layerThumbEpoch}
        getThumbnail={layerApi.getThumbnail}
        onAdd={layerApi.onAdd}
        onCreateGroup={() => layerApi.groupApi.onCreate([], nextGroupName(lang, groups))}
        onActive={layerApi.onActive}
        onFeedback={flashLayer}
        onOpenSheet={setLayerSheetId}
      />
    ) : null

  return (
    <div
      data-chrome="playground"
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden overscroll-none"
      style={{ background: "var(--studio-bg, #0f0e1a)", color: "var(--studio-fg, #e8e3f8)" }}
    >
      {pending || leaving ? (
        <CornerBusyMark lang={lang} className="corner-busy-studio" visible />
      ) : null}
      {remixOf ? (
        <p
          className="shrink-0 px-3 py-1.5 text-[12px]"
          style={{ background: "var(--studio-surface-2, #231f35)", borderBottom: "1px solid var(--studio-border-color, rgba(255,255,255,0.08))", color: "var(--studio-fg-muted, rgba(232,227,248,0.5))" }}
        >
          {copy.remixFrom[lang]} @{remixOf.authorUsername}
          {" · "}
          <a href={href(lang, `/creation/${remixOf.id}`)} className="hover:opacity-80 underline">
            {displayTitle(remixOf.title, lang)}
          </a>
        </p>
      ) : null}

      {/* ── TOP APPLICATION BAR ── */}
      <header
        className="playground-header flex shrink-0 items-center gap-2 px-2 py-1.5 sm:px-3 sm:py-2"
        style={{ background: "var(--studio-surface, #1a1829)", borderBottom: "1px solid var(--studio-border-color, rgba(255,255,255,0.08))", boxShadow: "0 1px 8px rgba(0,0,0,0.3)" }}
      >
        {/* Back button */}
        <button
          type="button"
          onClick={() => void leave()}
          disabled={leaving}
          aria-busy={leaving || undefined}
          aria-label={leaving ? copy.pixelLeaving[lang] : copy.pixelBack[lang]}
          title={leaving ? copy.pixelLeaving[lang] : copy.pixelBack[lang]}
          className={cn(
            "studio-hit s-btn border-transparent shrink-0 disabled:opacity-40",
          )}
        >
          <PixelIcon name="back" />
        </button>

        {/* PXLB Logo mark */}
        <div className="hidden shrink-0 items-center justify-center sm:flex" aria-hidden="true">
          <PxlbMark className="h-5 w-5" />
        </div>

        {/* Document title + status */}
        <div className="min-w-0 flex-1">
          <p
            className="truncate text-[13px] font-semibold md:text-[14px]"
            title={displayTitle(title, lang)}
            style={{ color: "var(--studio-fg, #e8e3f8)" }}
          >
            {displayTitle(title, lang)}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="truncate text-[11px] hover:underline"
              style={{ color: "var(--studio-fg-muted, rgba(232,227,248,0.5))" }}
              aria-label={copy.pixelCanvasSize[lang]}
              title={copy.pixelCanvasSize[lang]}
              onClick={() => setCanvasSizeOpen(true)}
            >
              {formatPixelSize(width, height)}
            </button>
            <span
              className={cn(
                "hidden items-center gap-1 text-[11px] md:inline-flex",
                saveStatus === "unsaved" ? "text-rose-400" : "",
              )}
              style={saveStatus !== "unsaved" ? { color: "var(--studio-fg-dim, rgba(232,227,248,0.3))" } : {}}
              title={saveLabel}
              role="status"
              aria-live="polite"
            >
              <span aria-hidden="true">·</span>
              <PixelIcon
                name={saveStatus === "saving" ? "save" : saveStatus === "unsaved" ? "clear" : "apply"}
              />
              <span>{saveLabel}</span>
            </span>
          </div>
        </div>

        {/* Zoom + history (desktop only) */}
        {!preview ? (
          <div className="hidden md:block">
            <div className="studio-row">
              {renderZoomWell()}
              <div className="mx-1.5 h-5 w-px shrink-0" style={{ background: "var(--studio-border-color, rgba(255,255,255,0.08))" }} aria-hidden="true" />
              {renderHistoryButtons()}
            </div>
          </div>
        ) : null}

        {/* Right actions */}
        <div className="studio-row ml-auto shrink-0">
          {!preview ? (
            <div className="hidden md:block">
              <button
                type="button"
                aria-label={copy.pixelInspector[lang]}
                title={copy.pixelInspector[lang]}
                aria-pressed={inspectorOpen}
                onClick={() => setInspectorOpen((value) => !value)}
                className={cn(
                  "studio-hit",
                  inspectorOpen ? "s-btn-active border-transparent" : "s-btn border-transparent",
                )}
              >
                <PixelIcon name="sliders" />
              </button>
            </div>
          ) : null}
          <button
            type="button"
            disabled={pending || leaving || !(dirty || metadataDirty)}
            aria-busy={(pending && busyIntent === "draft") || undefined}
            aria-label={
              pending && busyIntent === "draft" ? copy.pixelSaving[lang] : saveButtonLabel
            }
            title={pending && busyIntent === "draft" ? copy.pixelSaving[lang] : saveButtonLabel}
            onClick={() => void saveExplicit()}
            className={cn(
              "studio-hit shrink-0 px-0 s-btn border-transparent",
              dirty || metadataDirty
                ? "text-amber-300"
                : "",
              "disabled:opacity-40",
            )}
          >
            <PixelIcon name="save" />
          </button>
          <button
            type="button"
            aria-label={copy.pixelMore[lang]}
            title={copy.pixelMore[lang]}
            onClick={() => {
              setRotateHint(false)
              setMoreOpen(true)
            }}
            className="studio-hit s-btn border-transparent"
          >
            <PixelIcon name="more" />
          </button>
        </div>
      </header>

      {loadBroken || localDraftFailed || offline || errorState || paletteFullAlert ? (
        <div className="playground-chrome-alerts">
          {loadBroken ? <Alert tone="error">{copy.pixelLoadError[lang]}</Alert> : null}
          {localDraftFailed ? <Alert tone="error">{copy.draftLocalSaveFailed[lang]}</Alert> : null}
          {offline ? <Alert>{copy.pixelOffline[lang]}</Alert> : null}
          {!offline && errorState ? (
            <Alert tone="error">{copy.errors[errorState.error][lang]}</Alert>
          ) : null}
          {paletteFullAlert ? (
            <Alert tone="error">
              {copy.pixelPaletteFullStroke[lang].replace("{n}", String(PIXEL_DOCUMENT_PALETTE_MAX))}
            </Alert>
          ) : null}
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        {/* ── LEFT TOOL RAIL ── */}
        <aside
          ref={desktopRailRef}
          className="playground-tool-rail hidden min-h-0 shrink-0 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto p-1.5 md:flex"
          role="toolbar"
          aria-label={copy.pixelTools[lang]}
          style={{ width: "var(--studio-rail, 3.5rem)", background: "var(--studio-surface, #1a1829)", borderRight: "1px solid var(--studio-border-color, rgba(255,255,255,0.08))" }}
        >
          {renderToolButtons("desktop")}
        </aside>

        {/* ── CENTRAL CANVAS WORKSPACE ── */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div
            className="playground-stage relative flex min-h-0 flex-1 flex-col px-2 py-2 sm:px-3"
            style={{ background: "var(--studio-canvas-bg, #12111f)" }}
            onDragOver={(event) => {
              if (preview || pending || leaving) return
              if (![...event.dataTransfer.types].includes("Files")) return
              event.preventDefault()
              event.dataTransfer.dropEffect = "copy"
            }}
            onDrop={(event) => {
              if (preview || pending || leaving) return
              const file = event.dataTransfer.files?.[0]
              if (!file) return
              event.preventDefault()
              beginImportFile(file)
            }}
          >
            {preview && previewUrl ? (
              <PixelArt
                src={previewUrl}
                alt={copy.pixelPreviewAlt[lang]}
                variant="stage"
                fill
                className="min-h-0 flex-1"
              />
            ) : null}
            {boardReady ? (
              <>
              <PixelBoard
                key={boardEpoch}
                ref={boardRef}
                lang={lang}
                variant="studio"
                chrome={false}
                width={width}
                height={height}
                initialSource={boardSource}
                tool={tool}
                color={color}
                brushSize={brushSize}
                gridVisible={gridVisible}
                symmetry={symmetry}
                fillTolerance={fillTolerance}
                fillPattern={fillPattern}
                brushOptions={brushOptions}
                selectShape={selectShape}
                onToolChange={handleToolChange}
                onColorChange={setColor}
                onBrushSizeChange={setBrushSize}
                onGridVisibleChange={setGridVisible}
                onSymmetryChange={setSymmetry}
                onZoomChange={setZoom}
                onSelectionChange={setHasSelection}
                onClipboardChange={setHasClipboard}
                onLayersChange={setLayers}
                onTextStateChange={setTextState}
                onGroupsChange={setGroups}
                onEditFeedback={(kind) => {
                  if (kind === "copied") flashEdit(copy.pixelCopied[lang])
                  else if (kind === "cut") flashEdit(copy.pixelCutDone[lang])
                  else if (kind === "pasted") flashEdit(copy.pixelPasted[lang])
                  else if (kind === "text-layer") flashEdit(copy.pixelTextLayerBlocked[lang])
                  else if (kind === "text-locked") flashEdit(copy.pixelLayerLockedFlash[lang])
                  else if (kind === "text-max") flashEdit(copy.pixelTextMax[lang])
                  else flashEdit(copy.pixelClipboardEmpty[lang])
                }}
                onShapeDraftChange={(shapeDraft) => {
                  setShapeDraft(shapeDraft)
                  if (shapeDraft.active) setBrushSize(shapeDraft.strokeWidth)
                }}
                onPaletteChange={setDocumentPalette}
                onPaletteFull={() => setPaletteFullAlert(true)}
                onStrokeEnd={() => {
                  scheduleLocalSourceDraft()
                  setLayerThumbEpoch((value) => value + 1)
                }}
                onHistoryChange={setHistory}
                onHoverCell={reportHover}
                onViewChange={() => minimapRef.current?.sync()}
                onCanvasMenu={({ clientX, clientY }) => setCanvasMenu({ x: clientX, y: clientY })}
                className={preview ? "hidden" : "min-h-0 flex-1"}
              />
              <StudioMinimap
                ref={minimapRef}
                lang={lang}
                boardRef={boardRef}
                hidden={preview}
              />
              </>
            ) : (
              <div className={preview ? "hidden" : "min-h-0 flex-1"} aria-hidden="true" />
            )}
          </div>

          <div className="hidden md:block">{renderStatusBar("desktop")}</div>
        </div>

        {!preview && inspectorOpen ? (
          <StudioInspector
            lang={lang}
            color={color}
            documentPalette={documentPalette}
            brushSize={shapeDraft.active ? shapeDraft.strokeWidth : brushSize}
            hasSelection={hasSelection}
            hasClipboard={hasClipboard}
            layerPanel={
              layers.length > 0
                ? {
                    layers,
                    thumbEpoch: layerThumbEpoch,
                    ...layerApi,
                  }
                : undefined
            }
            typographyPanel={typographyPanel}
            showBrushControls={showBrushControls && !showShapeOptions}
            brushLabel={sizeLabel}
            showShapeOptions={showShapeOptions}
            shapeKind={
              tool === "rect" || tool === "ellipse" || tool === "bezier" || tool === "polygon"
                ? tool
                : null
            }
            shapeFilled={shapeDraft.filled}
            shapeMode={shapeDraft.mode}
            shapeWidth={shapeDraft.width}
            shapeHeight={shapeDraft.height}
            draftActive={shapeDraft.active}
            onColor={(hex) => {
              setColor(hex)
              if (tool === "eraser") handleToolChange("pencil", "programmatic")
            }}
            onBrushSize={setBrushSize}
            onPaletteMore={() => {
              setPaletteFullAlert(false)
              setPaletteOpen(true)
            }}
            onCopy={() => boardRef.current?.copySelection()}
            onCut={() => boardRef.current?.cutSelection()}
            onPaste={() => boardRef.current?.pasteClipboard()}
            onDelete={() => boardRef.current?.deleteSelection()}
            onRotateSelection={(degrees) => boardRef.current?.rotateSelection(degrees)}
            tool={tool}
            fillTolerance={fillTolerance}
            onFillTolerance={(value) => setFillTolerance(clampFillTolerance(value))}
            brushOptionsPanel={brushPanel}
            fillPatternPanel={fillPatternPanel}
            selectShape={selectShape}
            onSelectShape={setSelectShape}
            onInvertSelection={() => boardRef.current?.invertSelection()}
            onExpandSelection={() => boardRef.current?.expandSelection()}
            onContractSelection={() => boardRef.current?.contractSelection()}
            onShapeFilled={(filled) => boardRef.current?.updateShapeDraft({ filled })}
            onShapeMode={(mode) => boardRef.current?.updateShapeDraft({ mode })}
            onShapeSize={(size) => {
              setBrushSize(size)
              boardRef.current?.updateShapeDraft({ strokeWidth: size })
            }}
            onShapeWidth={(width) => boardRef.current?.updateShapeDraft({ width })}
            onShapeHeight={(height) => boardRef.current?.updateShapeDraft({ height })}
            onShapeApply={() => boardRef.current?.applyShapeDraft()}
            onShapeCancel={() => boardRef.current?.cancelShapeDraft()}
            toolLabel={toolLabel}
            symmetryControl={renderSymmetryButton()}
            symmetryStatus={symmetryModeLabel}
          />
        ) : null}
      </div>

      <div className="md:hidden">{renderStatusBar("mobile")}</div>

      <div className="playground-toolbar max-h-[45vh] shrink-0 overflow-y-auto overscroll-contain px-2 pt-2 sm:px-3 md:hidden"
        style={{ background: "var(--studio-surface, #1a1829)", borderTop: "1px solid var(--studio-border-color, rgba(255,255,255,0.08))" }}>
        <div className="studio-stack">
          {!preview ? (
            <div
              className="editor-mobile-view"
              role="toolbar"
              aria-label={copy.pixelViewControls[lang]}
            >
              {renderZoomWell()}
              {toolDividerMobile}
              {renderHistoryButtons()}
            </div>
          ) : null}
          <div
            ref={mobileToolRowRef}
            className="flex w-full items-center gap-1.5 overflow-x-auto pb-0.5"
            role="toolbar"
            aria-label={copy.pixelTools[lang]}
          >
            {renderToolButtons("mobile")}
            {showSymmetryControls ? (
              <>
                {toolDividerMobile}
                {renderSymmetryButton()}
              </>
            ) : null}
          </div>
          <div
            className="studio-row w-full"
            role="tablist"
            aria-label={copy.pixelInspector[lang]}
          >
            {(
              [
                ["options", copy.pixelToolOptions[lang], "sliders"],
                ["color", copy.pixelColor[lang], "palette"],
                ["layers", copy.pixelLayers[lang], "layers"],
              ] as const
            ).map(([id, label, icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={mobilePanel === id}
                className={cn(
                  "studio-control inline-flex min-w-0 flex-1 items-center justify-center gap-1 rounded-md border px-2 text-[12px] font-medium",
                  mobilePanel === id ? "s-btn-pressed border-transparent" : "s-btn border-transparent",
                )}
                onClick={() => setMobilePanel(id)}
              >
                <PixelIcon name={icon} />
                {label}
              </button>
            ))}
          </div>
          {mobilePanel === "options" ? (
            <>
              {showBrushControls ? (
                <div className="flex w-full flex-wrap items-center gap-1.5">
                  {brushSelect(mobileBrushId)}
                </div>
              ) : null}
              {brushPanel && (tool === "pencil" || tool === "circle" || tool === "eraser") ? (
                <details className="w-full">
                  <summary className="studio-control s-btn inline-flex cursor-pointer items-center border-transparent px-2.5 text-[12px] font-medium">
                    {copy.pixelBrushOptions[lang]}
                  </summary>
                  <div className="pt-2">{brushPanel}</div>
                </details>
              ) : null}
              {tool === "fill" || tool === "selectContiguous" || tool === "selectColor" ? (
                <div className="flex w-full items-center gap-2">
                  <label className="shrink-0 text-[12px] font-medium text-[var(--studio-fg)]/80" htmlFor={fillToleranceId}>
                    {tool === "fill" ? copy.pixelFillTolerance[lang] : copy.pixelSelectTolerance[lang]}
                  </label>
                  <input
                    id={fillToleranceId}
                    type="range"
                    min={0}
                    max={255}
                    step={1}
                    value={fillTolerance}
                    aria-label={tool === "fill" ? copy.pixelFillTolerance[lang] : copy.pixelSelectTolerance[lang]}
                    onChange={(event) => setFillTolerance(clampFillTolerance(Number(event.target.value)))}
                    className="min-w-0 flex-1 accent-[var(--studio-accent)]"
                  />
                  <span className="w-8 text-right text-[12px] tabular-nums text-[var(--studio-fg)]">{fillTolerance}</span>
                </div>
              ) : null}
              {tool === "fill" ? <div className="w-full">{fillPatternPanel}</div> : null}
              {tool === "selectPolygon" ? (
                <p className="w-full text-[12px] leading-relaxed text-[var(--studio-fg-muted)]">{copy.pixelSelectPolygonHint[lang]}</p>
              ) : null}
              {tool === "select" ? (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={copy.pixelSelectShape[lang]}>
                  <button
                    type="button"
                    className={cn(
                      "studio-control inline-flex items-center rounded-md border px-2.5 text-[12px] font-medium",
                      selectShape === "rect" ? "s-btn-pressed border-transparent" : "s-btn border-transparent",
                    )}
                    aria-pressed={selectShape === "rect"}
                    onClick={() => setSelectShape("rect")}
                  >
                    {copy.pixelSelectRect[lang]}
                  </button>
                  <button
                    type="button"
                    className={cn(
                      "studio-control inline-flex items-center rounded-md border px-2.5 text-[12px] font-medium",
                      selectShape === "ellipse" ? "s-btn-pressed border-transparent" : "s-btn border-transparent",
                    )}
                    aria-pressed={selectShape === "ellipse"}
                    onClick={() => setSelectShape("ellipse")}
                  >
                    {copy.pixelSelectEllipse[lang]}
                  </button>
                </div>
              ) : null}
              {shapeMobileOptions}
              {typographyPanel ? (
                <div className="max-h-64 w-full overflow-y-auto px-1 md:hidden">{typographyPanel}</div>
              ) : null}
              {selectionActions}
            </>
          ) : null}
          {mobilePanel === "color" ? paletteRow : null}
          {mobilePanel === "layers" ? layerActions : null}
        </div>
      </div>

      <StudioContextMenu
        lang={lang}
        open={Boolean(canvasMenu)}
        x={canvasMenu?.x ?? 0}
        y={canvasMenu?.y ?? 0}
        onClose={() => setCanvasMenu(null)}
        items={[
          {
            id: "undo",
            label: copy.pixelUndo[lang],
            disabled: !history.canUndo,
            onSelect: () => boardRef.current?.undo(),
          },
          {
            id: "redo",
            label: copy.pixelRedo[lang],
            disabled: !history.canRedo,
            onSelect: () => boardRef.current?.redo(),
          },
          { id: "sep-edit", type: "separator" },
          {
            id: "select-all",
            label: copy.pixelSelectAll[lang],
            onSelect: () => boardRef.current?.selectAll(),
          },
          {
            id: "invert",
            label: copy.pixelSelectInvert[lang],
            disabled: !hasSelection,
            onSelect: () => boardRef.current?.invertSelection(),
          },
          {
            id: "expand",
            label: copy.pixelSelectExpand[lang],
            disabled: !hasSelection,
            onSelect: () => boardRef.current?.expandSelection(),
          },
          {
            id: "contract",
            label: copy.pixelSelectContract[lang],
            disabled: !hasSelection,
            onSelect: () => boardRef.current?.contractSelection(),
          },
          {
            id: "copy",
            label: copy.pixelCopy[lang],
            disabled: !hasSelection,
            onSelect: () => boardRef.current?.copySelection(),
          },
          {
            id: "cut",
            label: copy.pixelCut[lang],
            disabled: !hasSelection,
            onSelect: () => boardRef.current?.cutSelection(),
          },
          {
            id: "paste",
            label: copy.pixelPaste[lang],
            disabled: !hasClipboard,
            onSelect: () => boardRef.current?.pasteClipboard(),
          },
          {
            id: "delete",
            label: copy.pixelDeleteSelection[lang],
            disabled: !hasSelection,
            danger: true,
            onSelect: () => boardRef.current?.deleteSelection(),
          },
          { id: "sep-view", type: "separator" },
          {
            id: "fit",
            label: copy.pixelFit[lang],
            onSelect: () => boardRef.current?.fit(),
          },
          {
            id: "grid",
            label: copy.pixelGridToggle[lang],
            onSelect: () => setGridVisible((value) => !value),
          },
        ]}
      />

      <Dialog
        open={canvasSizeOpen}
        onClose={() => setCanvasSizeOpen(false)}
        title={copy.pixelCanvasSize[lang]}
        closeLabel={copy.closeMenu[lang]}
      >
        <p className="text-[15px] font-medium text-fg">{formatPixelSize(width, height)}</p>
        <p className="mt-2 text-[13px] text-muted">{copy.pixelCanvasSizeLocked[lang]}</p>
      </Dialog>

      <Dialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        title={copy.pixelDiscard[lang]}
        closeLabel={copy.closeMenu[lang]}
      >
        <p className="text-[15px] text-fg">{copy.pixelDiscardConfirm[lang]}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => setDiscardOpen(false)}>
            {copy.createCancel[lang]}
          </Button>
          <Button type="button" onClick={() => void discardUnsaved()}>
            {copy.pixelDiscard[lang]}
          </Button>
        </div>
      </Dialog>

      <input
        ref={importInputRef}
        type="file"
        accept={PIXEL_IMPORT_ACCEPT}
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ""
          beginImportFile(file)
        }}
      />

      <ImportPixelArtDialog
        lang={lang}
        open={importOpen}
        file={importFile}
        canvasWidth={width}
        canvasHeight={height}
        documentPalette={documentPalette}
        onClose={() => {
          setImportOpen(false)
          setImportFile(null)
        }}
        onConfirm={(result) => {
          const imported = boardRef.current?.importPixelArtLayer({
            indices: result.indices,
            width: result.width,
            height: result.height,
            palette: result.palette,
            name: importFile?.name.replace(/\.[^.]+$/, "").slice(0, 32) || undefined,
          })
          setImportOpen(false)
          setImportFile(null)
          if (!imported || !imported.ok) {
            flashEdit(
              imported?.error === "layer_limit"
                ? copy.pixelImportLayerLimit[lang]
                : copy.pixelImportFailed[lang],
            )
            return
          }
          setDocumentPalette(boardRef.current?.getPalette() ?? documentPalette)
          flashEdit(copy.pixelImportDone[lang])
        }}
      />

      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title={copy.pixelMore[lang]} closeLabel={copy.closeMenu[lang]}>
        <div className="grid gap-4">
          <button
            type="button"
            className="studio-control inline-flex w-full items-center justify-center gap-2 rounded-[2px] border border-[#ff4f00] bg-[#ff4f00] px-3 text-[14px] font-medium text-white transition-colors hover:border-[#e04400] hover:bg-[#e04400] disabled:opacity-40"
            disabled={pending || leaving}
            aria-busy={(pending && busyIntent === "publish") || undefined}
            aria-label={
              pending && busyIntent === "publish"
                ? copy.pixelPublishing[lang]
                : copy.createPublish[lang]
            }
            onClick={() => {
              setMoreOpen(false)
              requestPublish()
            }}
          >
            <PixelIcon name="publish" />
            {copy.createPublish[lang]}
          </button>
          <div className="grid gap-1.5">
            <p className="text-[12px] font-medium text-muted">{copy.pixelViewControls[lang]}</p>
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2" role="toolbar" aria-label={copy.pixelViewControls[lang]}>
              <button
                type="button"
                className="studio-hit rounded-xl border border-line bg-soft text-fg disabled:opacity-40"
                disabled={pending}
                aria-label={preview ? copy.createEdit[lang] : copy.createPreview[lang]}
                title={preview ? copy.createEdit[lang] : copy.createPreview[lang]}
                onClick={() => {
                  setMoreOpen(false)
                  void togglePreview()
                }}
              >
                <PixelIcon name={preview ? "edit" : "eye"} />
              </button>
              <button
                type="button"
                className="studio-hit rounded-xl border border-line bg-soft text-fg"
                aria-label={copy.createDetailsMenu[lang]}
                title={copy.createDetailsMenu[lang]}
                onClick={() => {
                  setMoreOpen(false)
                  setDetailsOpen(true)
                }}
              >
                <PixelIcon name="text" />
              </button>
              <button
                type="button"
                className="studio-hit rounded-xl border border-line bg-soft text-fg"
                aria-label={copy.pixelPaletteManage[lang]}
                title={copy.pixelPaletteManage[lang]}
                onClick={() => {
                  setMoreOpen(false)
                  setPaletteManageOpen(true)
                }}
              >
                <PixelIcon name="sliders" />
              </button>
              <button
                type="button"
                className="studio-hit rounded-xl border border-line bg-soft text-fg disabled:opacity-40"
                aria-label={copy.pixelImport[lang]}
                title={copy.pixelImport[lang]}
                disabled={!canAddLayer(layers)}
                onClick={() => importInputRef.current?.click()}
              >
                <PixelIcon name="image" />
              </button>
            </div>
          </div>

          <div className="grid gap-1.5">
            <p className="text-[12px] font-medium text-muted">{copy.pixelCanvasSize[lang]}</p>
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2" role="toolbar" aria-label={copy.pixelCanvasSize[lang]}>
              <button
                type="button"
                className="studio-hit rounded-xl border border-line bg-soft text-fg"
                aria-label={copy.pixelFlipH[lang]}
                title={copy.pixelFlipH[lang]}
                onClick={() => {
                  boardRef.current?.flipHorizontal()
                  setMoreOpen(false)
                }}
              >
                <PixelIcon name="flip" />
              </button>
              <button
                type="button"
                className="studio-hit rounded-xl border border-line bg-soft text-fg"
                aria-label={copy.pixelFlipV[lang]}
                title={copy.pixelFlipV[lang]}
                onClick={() => {
                  boardRef.current?.flipVertical()
                  setMoreOpen(false)
                }}
              >
                <PixelIcon name="flipV" />
              </button>
              <button
                type="button"
                className="studio-hit rounded-xl border border-line bg-soft text-fg"
                aria-label={copy.pixelRotate90[lang]}
                title={copy.pixelRotate90[lang]}
                onClick={() => {
                  const ok = boardRef.current?.rotate90Cw() ?? false
                  if (!ok) setRotateHint(true)
                  else {
                    setRotateHint(false)
                    setMoreOpen(false)
                  }
                }}
              >
                <PixelIcon name="rotate" />
              </button>
              <button
                type="button"
                className="studio-hit rounded-xl border border-line bg-soft text-fg"
                aria-label={copy.pixelClearCanvas[lang]}
                title={copy.pixelClearCanvas[lang]}
                onClick={() => {
                  boardRef.current?.clearCanvas()
                  setMoreOpen(false)
                }}
              >
                <PixelIcon name="clear" />
              </button>
            </div>
            {rotateHint ? (
              <p className="text-[13px] text-brick">{copy.pixelRotateNeedSquare[lang]}</p>
            ) : null}
          </div>

          <div className="grid gap-1.5">
            <p className="text-[12px] font-medium text-muted">{copy.share[lang]}</p>
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2" role="toolbar" aria-label={copy.share[lang]}>
              {dirty || metadataDirty ? (
                <button
                  type="button"
                  className="studio-hit rounded-xl border border-line bg-soft text-fg disabled:opacity-40"
                  disabled={pending || leaving}
                  aria-label={copy.pixelDiscard[lang]}
                  title={copy.pixelDiscard[lang]}
                  onClick={() => {
                    setMoreOpen(false)
                    setDiscardOpen(true)
                  }}
                >
                  <PixelIcon name="minus" />
                </button>
              ) : null}
              {published ? (
                <button
                  type="button"
                  className="studio-hit rounded-xl border border-line bg-soft text-fg disabled:opacity-40"
                  disabled={pending}
                  aria-busy={(pending && busyIntent === "unpublish") || undefined}
                  aria-label={
                    pending && busyIntent === "unpublish"
                      ? copy.pixelUnpublishing[lang]
                      : copy.createUnpublish[lang]
                  }
                  title={
                    pending && busyIntent === "unpublish"
                      ? copy.pixelUnpublishing[lang]
                      : copy.createUnpublish[lang]
                  }
                  onClick={() => {
                    void persist("unpublish")
                    setMoreOpen(false)
                  }}
                >
                  <PixelIcon name="download" />
                </button>
              ) : null}
              {published ? (
                <a
                  href={href(lang, `/creation/${creation.id}`)}
                  className="studio-hit rounded-xl border border-line bg-soft text-fg"
                  aria-label={copy.createViewPublic[lang]}
                  title={copy.createViewPublic[lang]}
                >
                  <PixelIcon name="share" />
                </a>
              ) : null}
              <button
                type="button"
                className="studio-hit rounded-xl border border-line bg-soft !text-brick"
                aria-label={copy.createDelete[lang]}
                title={copy.createDelete[lang]}
                onClick={() => {
                  setMoreOpen(false)
                  setConfirmDelete(true)
                }}
              >
                <PixelIcon name="trash" />
              </button>
            </div>
          </div>
          <button
            type="button"
            className="studio-control inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-soft px-3 text-[14px] font-medium text-fg transition-colors hover:bg-card"
            onClick={() => {
              setMoreOpen(false)
              setTransformOpen(true)
            }}
          >
            <PixelIcon name="select" />
            {copy.transformOpen[lang]}
          </button>
          <button
            type="button"
            className="studio-control inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-line bg-soft px-3 text-[14px] font-medium text-fg transition-colors hover:bg-card"
            onClick={() => {
              setMoreOpen(false)
              setExportOpen(true)
            }}
          >
            <PixelIcon name="download" />
            {copy.exportOpen[lang]}
          </button>
          <CreationMoreMenu
            lang={lang}
            creationId={creation.id}
            ownerId={creation.user_id}
            viewerId={creation.user_id}
            status={statusPublished ? "published" : "draft"}
            allowPngDownload={creation.allow_png_download}
            width={width}
            height={height}
            title={title}
            variant="embedded"
            getNativePng={getNativePng}
            onDownloaded={() => setMoreOpen(false)}
          />
        </div>
      </Dialog>

      <TransformDialog
        lang={lang}
        open={transformOpen}
        onClose={() => setTransformOpen(false)}
        getDocument={getExportDocument}
        getSelectionBounds={getSelectionBounds}
        onApply={(request) =>
          boardRef.current?.applyTransform(request) ?? {
            changed: false,
            addedColors: 0,
            approximatedColors: 0,
            skipped: [],
          }
        }
        onApplied={() => setDocumentPalette(boardRef.current?.getPalette() ?? documentPalette)}
      />

      <ExportDialog
        lang={lang}
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        getDocument={getExportDocument}
        title={title}
      />

      <ColorPicker
        lang={lang}
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        value={color}
        documentPalette={documentPalette}
        onSelect={(hex) => {
          setPaletteFullAlert(false)
          setColor(hex)
          if (tool === "eraser") handleToolChange("pencil", "programmatic")
        }}
        onEnsureColors={(colors) => {
          const result = boardRef.current?.ensureColors(colors) ?? {
            palette: documentPalette,
            added: 0,
            truncated: true,
          }
          setDocumentPalette(result.palette)
          if (result.truncated) setPaletteFullAlert(true)
          else setPaletteFullAlert(false)
          return result
        }}
        onOpenManage={() => {
          setPaletteOpen(false)
          setPaletteManageOpen(true)
        }}
      />

      <LayerMobileSheet
        lang={lang}
        open={layerSheetId !== null}
        layerId={layerSheetId}
        layers={layers}
        onClose={() => setLayerSheetId(null)}
        getThumbnail={layerApi.getThumbnail}
        onDelete={layerApi.onDelete}
        onDuplicate={layerApi.onDuplicate}
        onMergeDown={layerApi.onMergeDown}
        onMergeVisible={layerApi.onMergeVisible}
        onVisible={layerApi.onVisible}
        onLocked={layerApi.onLocked}
        onRename={layerApi.onRename}
        onMove={layerApi.onMove}
        onStyle={layerApi.onStyle}
        groupApi={layerApi.groupApi}
        onFeedback={flashLayer}
      />

      <DocumentPaletteDialog
        lang={lang}
        open={paletteManageOpen}
        onClose={() => setPaletteManageOpen(false)}
        palette={documentPalette}
        activeColor={color}
        onSelect={(hex) => {
          setPaletteFullAlert(false)
          setColor(hex)
          if (tool === "eraser") handleToolChange("pencil", "programmatic")
        }}
        onReplace={(fromHex, toHex) => {
          boardRef.current?.replaceColor(fromHex, toHex)
          setColor(toHex)
          setPaletteFullAlert(false)
        }}
        onRemove={(hex) => {
          boardRef.current?.removeColor(hex)
          const nextPalette = boardRef.current?.getPalette() ?? documentPalette
          setDocumentPalette(nextPalette)
          const removed = normalizePixelHex(hex)
          const active = normalizePixelHex(color)
          const activeMissing =
            active === removed ||
            !nextPalette.some((item) => normalizePixelHex(item) === active)
          if (activeMissing) {
            const fallback =
              nextPalette.find((item) => normalizePixelHex(item) !== PIXEL_PAPER) ?? PIXEL_INK
            setColor(fallback)
          }
          setPaletteFullAlert(false)
        }}
      />

      <Dialog
        open={detailsOpen}
        onClose={() => setDetailsOpen(false)}
        title={copy.createDetailsTitle[lang]}
        closeLabel={copy.closeMenu[lang]}
      >
        <div className="grid gap-4">
          <label className="grid gap-1.5">
            <span className="text-[14px] font-medium text-fg">{copy.createCaptionLabel[lang]}</span>
            <textarea
              id="playground-caption"
              rows={4}
              maxLength={CREATION_CAPTION_MAX}
              value={caption}
              placeholder={copy.createCaptionPlaceholder[lang]}
              onChange={(event) => {
                const next = event.target.value
                setCaption(next)
                captionRef.current = next
                touchMetadata({ caption: next })
              }}
              className="w-full resize-y rounded-2xl border border-line bg-soft/70 px-3 py-2 text-[14px] leading-snug text-fg outline-none placeholder:text-muted focus:border-accent focus:bg-card"
            />
            <span className="text-[13px] text-muted">{copy.createCaptionHint[lang]}</span>
          </label>
          <CreationTagInput
            lang={lang}
            id="playground-tags"
            value={tags}
            onChange={(next) => {
              setTags(next)
              tagsRef.current = next
              touchMetadata({ tags: next })
            }}
          />
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              disabled={pending || (!metadataDirty && !dirty)}
              aria-busy={(pending && busyIntent === "draft") || undefined}
              onClick={() => {
                void saveExplicit().then((result) => {
                  if (result && "ok" in result) setDetailsOpen(false)
                })
              }}
            >
              {pending && busyIntent === "draft" ? copy.pixelSaving[lang] : saveButtonLabel}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setDetailsOpen(false)}>
              {copy.createDetailsDone[lang]}
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        open={nameOpen}
        onClose={() => setNameOpen(false)}
        title={copy.worksNamePublishTitle[lang]}
        closeLabel={copy.closeMenu[lang]}
      >
        <p className="text-[15px] text-muted">{copy.worksNamePublishHint[lang]}</p>
        <label className="mt-4 block text-[13px] font-medium" htmlFor="publish-title">
          {copy.createTitleLabel[lang]}
        </label>
        <input
          id="publish-title"
          maxLength={CREATION_TITLE_MAX}
          value={publishName}
          placeholder={copy.worksNamePlaceholder[lang]}
          onChange={(event) => {
            setPublishName(event.target.value)
            setNameError(false)
          }}
          className="mt-2 w-full rounded-2xl border border-line bg-soft/70 px-3 py-2 text-[15px] text-fg outline-none placeholder:text-muted focus:border-accent focus:bg-card"
        />
        {nameError ? (
          <p className="mt-2 text-[13px] text-brick">{copy.errors.title_required[lang]}</p>
        ) : null}
        <label className="mt-4 grid gap-1.5">
          <span className="text-[13px] font-medium text-fg">{copy.createCaptionLabel[lang]}</span>
          <textarea
            id="publish-caption"
            rows={3}
            maxLength={CREATION_CAPTION_MAX}
            value={caption}
            placeholder={copy.createCaptionPlaceholder[lang]}
            onChange={(event) => {
              const next = event.target.value
              setCaption(next)
              captionRef.current = next
              touchMetadata({ caption: next })
            }}
            className="w-full resize-y rounded-2xl border border-line bg-soft/70 px-3 py-2 text-[14px] text-fg outline-none placeholder:text-muted focus:border-accent focus:bg-card"
          />
        </label>
        <div className="mt-4">
          <CreationTagInput
            lang={lang}
            id="publish-tags"
            value={tags}
            onChange={(next) => {
              setTags(next)
              tagsRef.current = next
              touchMetadata({ tags: next })
            }}
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            type="button"
            disabled={pending}
            aria-busy={(pending && busyIntent === "publish") || undefined}
            onClick={confirmNameAndPublish}
          >
            {pending && busyIntent === "publish" ? copy.pixelPublishing[lang] : copy.createPublish[lang]}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setNameOpen(false)}>
            {copy.createCancel[lang]}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={captionNudgeOpen}
        onClose={() => setCaptionNudgeOpen(false)}
        title={copy.worksPublishCaptionNudgeTitle[lang]}
        closeLabel={copy.closeMenu[lang]}
      >
        <p className="text-[15px] text-muted">{copy.worksPublishCaptionNudgeBody[lang]}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button
            type="button"
            onClick={() => {
              setCaptionNudgeOpen(false)
              setDetailsOpen(true)
            }}
          >
            {copy.worksPublishCaptionAdd[lang]}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={pending}
            onClick={() => {
              setCaptionNudgeOpen(false)
              runPublish()
            }}
          >
            {copy.worksPublishCaptionSkip[lang]}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={publishDoneOpen}
        onClose={() => setPublishDoneOpen(false)}
        title={copy.worksPublishDoneTitle[lang]}
        closeLabel={copy.closeMenu[lang]}
      >
        <div className="mb-3 flex items-center gap-3 rounded-2xl border border-accent/30 bg-primary-soft p-3">
          <PixelCat variant="celebrating" size="md" animated="bounce" />
          <p className="text-[14px] leading-relaxed text-fg">{copy.worksPublishDoneBody[lang]}</p>
        </div>
        {!captionRef.current.trim() ? (
          <p className="mt-2 text-[13px] text-muted">{copy.worksPublishAddCaptionHint[lang]}</p>
        ) : null}
        {contextError ? (
          <Alert tone="error" flat className="mt-3">
            {contextError}
          </Alert>
        ) : null}
        {challengeContext || groupContext ? (
          <div className="mt-3 flex flex-col gap-2">
            {challengeContext ? (
              challengeSubmitted ? (
                <a
                  href={href(lang, `/challenges/${challengeContext.slug}`)}
                  className={buttonClassName({ className: "w-full justify-center" })}
                >
                  {challengeContext.title} →
                </a>
              ) : (
                <Button
                  type="button"
                  disabled={contextSubmitting !== null}
                  onClick={() => {
                    setContextError(null)
                    setContextSubmitting("challenge")
                    const fd = new FormData()
                    fd.set("challengeId", challengeContext.id)
                    fd.set("creationId", creation.id)
                    void submitChallengeEntryAction(null, fd)
                      .then((res) => {
                        if (res && "ok" in res && res.ok) setChallengeSubmitted(true)
                        else setContextError(copy.errors.invalid_input[lang])
                      })
                      .finally(() => setContextSubmitting(null))
                  }}
                >
                  {copy.createSubmitToChallengeCta[lang].replace(
                    "{title}",
                    challengeContext.title,
                  )}
                </Button>
              )
            ) : null}

            {groupContext ? (
              groupShared ? (
                <a
                  href={href(lang, `/groups/${groupContext.slug}`)}
                  className={buttonClassName({ className: "w-full justify-center" })}
                >
                  {groupContext.name} →
                </a>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  disabled={contextSubmitting !== null}
                  onClick={() => {
                    setContextError(null)
                    setContextSubmitting("group")
                    const fd = new FormData()
                    fd.set("groupId", groupContext.id)
                    fd.set("creationId", creation.id)
                    fd.set("body", titleRef.current.trim() || groupContext.name)
                    void createGroupPostAction(null, fd)
                      .then((res) => {
                        if (res && "ok" in res && res.ok) setGroupShared(true)
                        else setContextError(copy.errors.invalid_input[lang])
                      })
                      .finally(() => setContextSubmitting(null))
                  }}
                >
                  {copy.createShareToGroupCta[lang].replace("{name}", groupContext.name)}
                </Button>
              )
            ) : null}
          </div>
        ) : null}
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          <a
            href={href(lang, `/creation/${creation.id}`)}
            className={buttonClassName({ className: "w-full justify-center sm:w-auto" })}
          >
            {copy.worksViewWork[lang]}
          </a>
          <Button
            type="button"
            variant="outline"
            className="w-full justify-center sm:w-auto"
            onClick={() => {
              const url =
                typeof window !== "undefined"
                  ? `${window.location.origin}${href(lang, `/creation/${creation.id}`)}`
                  : href(lang, `/creation/${creation.id}`)
              void navigator.clipboard?.writeText(url)
            }}
          >
            <PixelIcon name="share" />
            {copy.share[lang]}
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="w-full justify-center sm:w-auto"
            onClick={() => setPublishDoneOpen(false)}
          >
            {copy.worksKeepEditing[lang]}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={leaveConfirmOpen}
        onClose={() => setLeaveConfirmOpen(false)}
        title={copy.pixelLeaveUnsavedTitle[lang]}
        closeLabel={copy.closeMenu[lang]}
      >
        <p className="text-[15px] text-muted">{copy.pixelLeaveUnsavedBody[lang]}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button type="button" disabled={leaving || pending} onClick={() => void leaveSaveAndGo()}>
            {leaving || (pending && busyIntent === "draft")
              ? copy.pixelLeaving[lang]
              : saveButtonLabel}
          </Button>
          <Button type="button" variant="secondary" onClick={leaveWithoutSaving}>
            {copy.pixelLeaveDiscard[lang]}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={leaveBlockedOpen}
        onClose={() => setLeaveBlockedOpen(false)}
        title={copy.pixelLeaveBlockedTitle[lang]}
        closeLabel={copy.closeMenu[lang]}
      >
        <p className="text-[15px] text-muted">{copy.pixelLeaveBlockedBody[lang]}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button type="button" disabled={leaving || pending} onClick={retryLeave}>
            {leaving ? copy.pixelLeaving[lang] : copy.pixelLeaveRetry[lang]}
          </Button>
          <Button type="button" variant="secondary" onClick={leaveWithoutSaving}>
            {copy.pixelLeaveDiscard[lang]}
          </Button>
        </div>
      </Dialog>

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title={copy.createDelete[lang]}
        closeLabel={copy.closeMenu[lang]}
      >
        <DeleteCreationCopy
          lang={lang}
          title={title.trim() ? title.trim() : displayTitle(creation.title, lang)}
          published={statusPublished}
        />
        <div className="mt-4 flex flex-wrap gap-3">
          <form action={deleteCreationAction}>
            <input type="hidden" name="lang" value={lang} />
            <input type="hidden" name="id" value={creation.id} />
            <PlaygroundDeleteSubmit lang={lang} />
          </form>
          <Button type="button" variant="secondary" onClick={() => setConfirmDelete(false)}>
            {copy.createCancel[lang]}
          </Button>
        </div>
      </Dialog>
    </div>
  )
}
