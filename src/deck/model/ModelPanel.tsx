import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import type { Focus } from '../../brain/regions'
import { isColor, type CatalogPart } from '../../model/catalog'
import { findParts, modelFormat, parseModel } from '../../model/gltfParts'
import { isUploadedModel, modelRecordIdOf, useCatalog, useModel } from '../../model/modelStore'
import { useSession } from '../../sync/session'
import { DEFAULT_MODEL, LIMITS, type ModelPartInfo, type ModelRecord } from '../../sync/schema'
import { useStage } from '../../stage/focusStore'
import { useDeck } from '../deckStore'
import { Icon } from '../toolbar/parts'

// The Firebase side loads in its own chunk, which is already there by the time anyone edits.
const models = () => import('../../sync/models')
const library = () => import('../../sync/library')

const megabytes = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`

/**
 * The deck's 3D model, beside the stage so the model stays in view: which model it shows, importing
 * another, naming its parts and what glows on each slide. Right after an import it first asks the
 * person to confirm what each part is called.
 */
const close = () => useModel.getState().setPanel('closed')

export function ModelPanel() {
  const panel = useModel((s) => s.panel)
  const side = useStage((s) => s.side)

  // Esc closes the panel before it would leave input mode.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      if (event.target instanceof HTMLElement && event.target.closest('.model-panel')) event.target.blur()
      close()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])

  return (
    <motion.aside
      className="model-panel"
      // On the text's side, opposite the model. With the model in the middle or not shown, on the left.
      data-side={side === 'left' ? 'right' : 'left'}
      role="dialog"
      aria-label={panel === 'onboarding' ? 'Name the model’s parts' : '3D model settings'}
      initial={{ opacity: 0, x: side === 'left' ? 16 : -16 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: side === 'left' ? 16 : -16 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      {panel === 'onboarding' ? <Onboarding onClose={close} /> : <Settings onClose={close} />}
    </motion.aside>
  )
}

function Header({ title, onClose, children }: { title: string; onClose: () => void; children?: ReactNode }) {
  return (
    <div className="model-panel-header">
      <h2>{title}</h2>
      {children}
      <button type="button" className="model-close" aria-label="Close" title="Close (Esc)" onClick={onClose}>
        <Icon d="M4 4l8 8 M12 4l-8 8" />
      </button>
    </div>
  )
}

// ---- Settings ----------------------------------------------------------------------------------

function Settings({ onClose }: { onClose: () => void }) {
  const catalog = useCatalog()
  const record = useModel((s) => s.record)
  const model = useModel((s) => s.model)
  const [problem, setProblem] = useState<string | null>(null)

  return (
    <>
      <Header title="3D model" onClose={onClose} />
      <div className="model-panel-body">
        <ModelSource onProblem={setProblem} />
        {problem && (
          <p className="model-error" role="alert">
            {problem}
          </p>
        )}
        {isUploadedModel(model) && record?.kind === 'uploaded' && !record.onboarded && (
          <button type="button" className="model-wide" onClick={() => useModel.getState().setPanel('onboarding')}>
            Name this model’s parts
          </button>
        )}
        {catalog.parts.length > 0 && (
          <>
            <SlideGlow />
            <PartList onProblem={setProblem} />
          </>
        )}
      </div>
    </>
  )
}

/** Which model the deck shows, with importing another and going back to the brain. */
function ModelSource({ onProblem }: { onProblem: (problem: string | null) => void }) {
  const model = useModel((s) => s.model)
  const record = useModel((s) => s.record)
  const status = useModel((s) => s.status)
  const loadProblem = useModel((s) => s.problem)
  const progress = useModel((s) => s.progress)
  const deckId = useSession((s) => s.deckId)
  const [busy, setBusy] = useState<string | null>(null)
  const [upload, setUpload] = useState<number | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  const uploaded = isUploadedModel(model)

  const importFile = async (file: File) => {
    if (!deckId) return
    onProblem(null)
    setBusy('Reading the model…')
    try {
      const sync = await models()
      const bytes = await file.arrayBuffer()
      const tooBig = sync.modelFileProblem(bytes.byteLength)
      if (tooBig) throw new Error(tooBig)
      const format = modelFormat(bytes)
      if (!format) throw new Error('This file is not a glTF model. Choose a .glb or .gltf file.')
      const found = findParts(await parseModel(bytes), LIMITS.modelParts)
      if (found.length === 0) throw new Error('This model has nothing to show: it has no meshes.')
      const parts: ModelPartInfo[] = found.map((part) => ({ id: part.id, node: part.node, label: '', color: '' }))
      setBusy('Saving the model to this deck…')
      const modelId = await sync.uploadModel(deckId, { name: file.name, format, bytes }, parts, setUpload)
      // It is shown from these bytes rather than downloaded again.
      useModel.setState({ file: { modelId, bytes } })
      await (await library()).updateCard(deckId, { model: `uploaded:${modelId}` })
      useModel.getState().setPanel('onboarding')
    } catch (error) {
      onProblem(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(null)
      setUpload(null)
    }
  }

  const switchToBrain = async () => {
    if (!deckId) return
    onProblem(null)
    setBusy('Switching to the brain…')
    try {
      await (await library()).updateCard(deckId, { model: DEFAULT_MODEL })
    } catch (error) {
      onProblem(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(null)
    }
  }

  const state =
    busy !== null
      ? `${busy}${upload !== null ? ` ${Math.round(upload * 100)}%` : ''}`
      : status === 'loading'
        ? `Downloading the model…${progress !== null ? ` ${Math.round(progress * 100)}%` : ''}`
        : status === 'error'
          ? loadProblem
          : null

  return (
    <section className="model-section">
      <div className="model-current">
        <span className="model-badge" aria-hidden="true">
          <Icon d="M8 1.8l5.4 3.1v6.2L8 14.2l-5.4-3.1V4.9z M2.6 4.9L8 8l5.4-3.1 M8 8v6.2" />
        </span>
        <span className="model-name">
          <strong>{uploaded ? record?.name || 'Imported model' : 'Brain'}</strong>
          <small>
            {uploaded
              ? record?.kind === 'uploaded'
                ? `${record.parts.length} part${record.parts.length === 1 ? '' : 's'} · ${megabytes(record.byteLength)}`
                : 'Imported model'
              : 'Built in'}
          </small>
        </span>
      </div>
      {state && (
        <p className={status === 'error' && busy === null ? 'model-error' : 'model-note'} role="status">
          {state}
        </p>
      )}
      <div className="model-actions">
        <button type="button" disabled={busy !== null || !deckId} onClick={() => picker.current?.click()}>
          <Icon d="M8 10.5V2.5 M4.8 5.7L8 2.5l3.2 3.2 M2.5 10.5v3h11v-3" />
          Import 3D model…
        </button>
        {uploaded && (
          <button type="button" disabled={busy !== null} onClick={() => void switchToBrain()}>
            Use the brain
          </button>
        )}
      </div>
      <p className="model-note">
        A .glb file (or a .gltf with everything inside it), up to {LIMITS.modelBytes / 1024 / 1024} MB. Everyone who can
        open this deck sees it.
      </p>
      <input
        ref={picker}
        type="file"
        accept=".glb,.gltf,model/gltf-binary,model/gltf+json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void importFile(file)
        }}
      />
    </section>
  )
}

/** The current slide's parts and paths, each a toggle: what glows on this slide. */
function SlideGlow() {
  const catalog = useCatalog()
  const slideId = useDeck((s) => s.slide)
  const sections = useDeck((s) => s.sections)
  const slide = sections.flatMap((sec) => sec.slides).find((sl) => sl.id === slideId)
  const where = slideNumber(sections, slideId)
  if (!slide) return null
  const focus = slide.focus
  const lit = (list: string[]) => list.filter((id) => catalog.part(id) || catalog.path(id))
  // Parts of another model this slide lights stay, for when the deck switches back to it.
  const unlit = (list: string[]) => list.filter((id) => !catalog.part(id) && !catalog.path(id))
  const set = (next: Pick<Focus, 'parts' | 'paths'>) => useDeck.getState().setSlideFocus(slide.id, next)
  const toggle = (kind: 'parts' | 'paths', id: string) => {
    const list = focus[kind].includes(id) ? focus[kind].filter((x) => x !== id) : [...focus[kind], id]
    set({ ...focus, [kind]: list })
  }
  const nothing = lit(focus.parts).length === 0 && lit(focus.paths).length === 0
  const full = focus.parts.length >= LIMITS.partsPerSlide

  return (
    <section className="model-section">
      <h3>
        Glows on slide {where}
        <button
          type="button"
          className="model-link"
          disabled={nothing}
          title="Light nothing: the whole model turns slowly"
          onClick={() => set({ parts: unlit(focus.parts), paths: unlit(focus.paths) })}
        >
          Clear
        </button>
      </h3>
      <div className="model-chips" role="group" aria-label={`Parts that glow on slide ${where}`}>
        {catalog.parts.map((part) => {
          const on = focus.parts.includes(part.id)
          return (
            <button
              key={part.id}
              type="button"
              className="model-chip"
              aria-pressed={on}
              disabled={!on && full}
              onClick={() => toggle('parts', part.id)}
            >
              <span className="model-dot" style={{ background: part.color }} />
              {part.label}
            </button>
          )
        })}
      </div>
      {catalog.paths.length > 0 && (
        <div className="model-chips" role="group" aria-label={`Paths that glow on slide ${where}`}>
          {catalog.paths.map((path) => (
            <button
              key={path.id}
              type="button"
              className="model-chip"
              aria-pressed={focus.paths.includes(path.id)}
              onClick={() => toggle('paths', path.id)}
            >
              <Icon d="M3 12c2-6 8-6 10 0 M3 12h0 M13 12h0" />
              {path.label}
            </button>
          ))}
        </div>
      )}
      <p className="model-note">
        {nothing
          ? 'Nothing is lit, so this slide shows the whole model, turning slowly.'
          : 'The lit parts glow and the camera frames them; the rest fades to glass.'}
      </p>
    </section>
  )
}

/** "2.3": the section's place in the deck and the slide's in its section, as the toolbar shows it. */
function slideNumber(sections: { slides: { id: string }[] }[], slideId: string) {
  const s = sections.findIndex((sec) => sec.slides.some((sl) => sl.id === slideId))
  return s === -1 ? '' : `${s + 1}.${sections[s].slides.findIndex((sl) => sl.id === slideId) + 1}`
}

/**
 * Saves what people call a model's parts. The brain's record holds only the names and colours
 * someone changed; an imported model's holds every part.
 */
async function saveParts(change: (parts: ModelPartInfo[]) => ModelPartInfo[], onboarded?: boolean) {
  const { deckId } = useSession.getState()
  const { model, record } = useModel.getState()
  if (!deckId) return
  const sync = await models()
  const recordId = modelRecordIdOf(model)
  const next = (base: Omit<ModelRecord, 'id'>) => ({
    ...base,
    parts: change(base.parts),
    onboarded: onboarded ?? base.onboarded,
  })
  // Shown at once; the saved record replaces it when it comes back.
  const shown = record ?? (isUploadedModel(model) ? null : { id: recordId, ...sync.emptyBrainRecord() })
  if (shown) useModel.setState({ record: { ...next(shown), id: recordId } })
  try {
    await sync.saveModelRecord(deckId, recordId, (current) => next(current ?? sync.emptyBrainRecord()))
  } catch (error) {
    // Back to what the server has.
    if (useModel.getState().model === model) useModel.setState({ record })
    throw error
  }
}

/** Gives one part a name or colour, in a part list. Empty means the model's own. */
function withPart(parts: ModelPartInfo[], id: string, patch: Partial<ModelPartInfo>): ModelPartInfo[] {
  const existing = parts.find((p) => p.id === id)
  if (existing) return parts.map((p) => (p.id === id ? { ...p, ...patch } : p))
  // Only the brain's parts can be missing: it keeps just the ones someone changed.
  return [...parts, { id, node: id, label: '', color: '', ...patch }]
}

/** Every part: its colour and name, lighting it up to find it, and the slides it glows on. */
function PartList({ onProblem }: { onProblem: (problem: string | null) => void }) {
  const catalog = useCatalog()
  const [open, setOpen] = useState<string | null>(null)
  const preview = useModel((s) => s.preview)

  const save = (id: string, patch: Partial<ModelPartInfo>) => {
    onProblem(null)
    saveParts((parts) => withPart(parts, id, patch)).catch((error: Error) => onProblem(error.message))
  }

  return (
    <section className="model-section">
      <h3>Parts</h3>
      <ul className="model-parts">
        {catalog.parts.map((part) => (
          <PartRow
            key={part.id}
            part={part}
            previewing={preview === part.id}
            open={open === part.id}
            onToggleOpen={() => setOpen((was) => (was === part.id ? null : part.id))}
            onSave={(patch) => save(part.id, patch)}
          />
        ))}
      </ul>
    </section>
  )
}

function PartRow({
  part,
  previewing,
  open,
  onToggleOpen,
  onSave,
}: {
  part: CatalogPart
  previewing: boolean
  open: boolean
  onToggleOpen: () => void
  onSave: (patch: Partial<ModelPartInfo>) => void
}) {
  const sections = useDeck((s) => s.sections)
  // What is being typed or picked, until it is saved. Otherwise the part's own, which follows
  // anyone else renaming it.
  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [colorDraft, setColorDraft] = useState<string | null>(null)
  const name = nameDraft ?? part.label
  const color = colorDraft ?? part.color

  const colorTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(colorTimer.current), [])

  const slides = sections.flatMap((sec, s) =>
    sec.slides.map((sl, i) => ({ id: sl.id, number: `${s + 1}.${i + 1}`, title: sl.title, focus: sl.focus })),
  )
  const litOn = slides.filter((sl) => sl.focus.parts.includes(part.id))

  const commitName = () => {
    const next = name.trim().slice(0, LIMITS.partLabelLength)
    if (next && next !== part.label) onSave({ label: next })
    setNameDraft(null)
  }

  const toggleSlide = (slide: (typeof slides)[number]) => {
    const on = slide.focus.parts.includes(part.id)
    if (!on && slide.focus.parts.length >= LIMITS.partsPerSlide) return
    const parts = on ? slide.focus.parts.filter((id) => id !== part.id) : [...slide.focus.parts, part.id]
    useDeck.getState().setSlideFocus(slide.id, { parts, paths: slide.focus.paths })
  }

  return (
    <li className="model-part" data-previewing={previewing || undefined}>
      <div className="model-part-row">
        <label className="model-color" title="Glow colour" style={{ background: color }}>
          <input
            type="color"
            value={color}
            aria-label={`Glow colour of ${part.label}`}
            onChange={(event) => {
              const next = event.target.value.toLowerCase()
              setColorDraft(next)
              clearTimeout(colorTimer.current)
              // A colour picker sends a change for every step of a drag; only where it stops is saved.
              colorTimer.current = setTimeout(() => {
                if (isColor(next)) onSave({ color: next })
                setColorDraft(null)
              }, 500)
            }}
          />
        </label>
        <input
          className="model-part-name"
          value={name}
          maxLength={LIMITS.partLabelLength}
          aria-label="Part name"
          onFocus={() => {
            setNameDraft(part.label)
            useModel.getState().setPreview(part.id)
          }}
          onChange={(event) => setNameDraft(event.target.value)}
          onBlur={() => {
            commitName()
            useModel.getState().setPreview(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.currentTarget.blur()
          }}
        />
        <button
          type="button"
          className="model-icon"
          aria-pressed={previewing}
          title={previewing ? 'Stop showing this part' : 'Light up this part on the model to find it'}
          aria-label={`Show ${part.label}`}
          onClick={() => useModel.getState().setPreview(previewing ? null : part.id)}
        >
          <Icon d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z M8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 1 0 0-3.6" />
        </button>
        <button
          type="button"
          className="model-slides"
          aria-expanded={open}
          title="Choose the slides this part glows on"
          onClick={onToggleOpen}
        >
          {litOn.length === 0
            ? 'No slides'
            : litOn.length === 1
              ? `Slide ${litOn[0].number}`
              : `${litOn.length} slides`}
          <Icon d="M5 6.5l3 3 3-3" />
        </button>
      </div>
      {open && (
        <div className="model-slide-picks" role="group" aria-label={`Slides ${part.label} glows on`}>
          {slides.map((slide) => (
            <button
              key={slide.id}
              type="button"
              aria-pressed={slide.focus.parts.includes(part.id)}
              title={slide.title || `Slide ${slide.number}`}
              onClick={() => toggleSlide(slide)}
            >
              {slide.number}
            </button>
          ))}
        </div>
      )}
    </li>
  )
}

// ---- Onboarding --------------------------------------------------------------------------------

/**
 * Straight after an import: the parts found in the file, each with a first guess at its name, for
 * the person to confirm or correct. Focusing a name lights that part up on the model.
 */
function Onboarding({ onClose }: { onClose: () => void }) {
  const catalog = useCatalog()
  const record = useModel((s) => s.record)
  const preview = useModel((s) => s.preview)
  const [names, setNames] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const nameOf = (part: CatalogPart) => names[part.id] ?? part.label

  // The list waits for the model's record, which follows the import by a moment.
  if (record?.kind !== 'uploaded') {
    return (
      <>
        <Header title="Name the parts" onClose={onClose} />
        <div className="model-panel-body">
          <p className="model-note">Getting the model’s parts…</p>
        </div>
      </>
    )
  }

  const finish = async (confirmed: boolean) => {
    if (!confirmed) {
      useModel.getState().setPanel('closed')
      return
    }
    setSaving(true)
    setProblem(null)
    try {
      await saveParts(
        (parts) =>
          parts.map((p) => {
            const part = catalog.part(p.id)
            const label = part ? nameOf(part).trim().slice(0, LIMITS.partLabelLength) : p.label
            return { ...p, label: label || p.label }
          }),
        true,
      )
      useModel.getState().setPanel('settings')
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    } finally {
      setSaving(false)
    }
  }

  const count = catalog.parts.length
  return (
    <>
      <Header title="Name the parts" onClose={onClose} />
      <div className="model-panel-body">
        <p className="model-lead">
          <strong>{record.name}</strong> has {count} part{count === 1 ? '' : 's'}. Check what each one is called: tap a
          name to light that part up on the model. Slides use these names to say what glows.
        </p>
        {count >= LIMITS.modelParts && (
          <p className="model-note">
            This model has more pieces than that, so small pieces were grouped with what they belong to.
          </p>
        )}
        <ol className="model-parts model-onboarding">
          {catalog.parts.map((part, index) => (
            <li key={part.id} className="model-part" data-previewing={preview === part.id || undefined}>
              <div className="model-part-row">
                <span className="model-dot" style={{ background: part.color }} aria-hidden="true" />
                <input
                  className="model-part-name"
                  value={nameOf(part)}
                  maxLength={LIMITS.partLabelLength}
                  aria-label={`Name of part ${index + 1}${part.label ? ` (found as “${part.label}”)` : ''}`}
                  onFocus={() => useModel.getState().setPreview(part.id)}
                  onChange={(event) => setNames((was) => ({ ...was, [part.id]: event.target.value }))}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter') return
                    event.preventDefault()
                    // On to the next name, as in a form.
                    const inputs = [...document.querySelectorAll<HTMLInputElement>('.model-onboarding input')]
                    inputs[inputs.indexOf(event.currentTarget) + 1]?.focus()
                  }}
                />
                <button
                  type="button"
                  className="model-icon"
                  aria-pressed={preview === part.id}
                  aria-label={`Show part ${index + 1}`}
                  title="Light up this part on the model"
                  onClick={() => useModel.getState().setPreview(preview === part.id ? null : part.id)}
                >
                  <Icon d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z M8 6.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 1 0 0-3.6" />
                </button>
              </div>
            </li>
          ))}
        </ol>
        {problem && (
          <p className="model-error" role="alert">
            {problem}
          </p>
        )}
      </div>
      <div className="model-panel-footer">
        <button type="button" className="password-cancel" disabled={saving} onClick={() => void finish(false)}>
          Later
        </button>
        <button type="button" className="password-submit" disabled={saving} onClick={() => void finish(true)}>
          {saving ? 'Saving…' : 'These names are right'}
        </button>
      </div>
    </>
  )
}
