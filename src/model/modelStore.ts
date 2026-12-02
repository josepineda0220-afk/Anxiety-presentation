/**
 * The open deck's model: which one it is, its parts' settings and, for an imported model, its file.
 * No Firebase imports: src/sync/models.ts fills it in, and the stage and the model settings read it.
 */
import { useMemo } from 'react'
import { create } from 'zustand'
import { DEFAULT_MODEL, type ModelRecord } from '../sync/schema'
import { brainCatalog, uploadedCatalog, type ModelCatalog } from './catalog'

export type ModelPanel = 'closed' | 'settings' | 'onboarding'

interface ModelState {
  /** The deck card's model: `builtin:brain`, or `uploaded:` and the model's id. */
  model: string
  /** The model's settings: an imported model's parts, or the names and colours given the brain's. */
  record: ModelRecord | null
  /** The imported model's file, once it has downloaded, and the model it belongs to. */
  file: { modelId: string; bytes: ArrayBuffer } | null
  status: 'ready' | 'loading' | 'error'
  /** What went wrong loading the model, in words for the person. */
  problem: string | null
  /** How much of the file has downloaded, 0 to 1, while it does. */
  progress: number | null
  /** A part lit for a moment from the settings or the setup, whatever the slide shows. */
  preview: string | null
  panel: ModelPanel
  setPanel: (panel: ModelPanel) => void
  setPreview: (partId: string | null) => void
  reset: () => void
}

const initial = {
  model: DEFAULT_MODEL,
  record: null,
  file: null,
  status: 'ready' as const,
  problem: null,
  progress: null,
  preview: null,
  panel: 'closed' as ModelPanel,
}

export const useModel = create<ModelState>((set) => ({
  ...initial,
  setPanel: (panel) => set({ panel, preview: null }),
  setPreview: (preview) => set({ preview }),
  reset: () => set(initial),
}))

export const isUploadedModel = (model: string) => model.startsWith('uploaded:')

/** The record id of the model a card names; see modelRecordId in schema.ts. */
export { modelRecordId as modelRecordIdOf } from '../sync/schema'

/** The parts and paths of the deck's model, as slides and the stage use them. */
export function catalogFor(model: string, record: ModelRecord | null): ModelCatalog {
  if (isUploadedModel(model)) {
    return record?.kind === 'uploaded' ? uploadedCatalog(record) : uploadedCatalog({ ...emptyRecord, id: '' })
  }
  return brainCatalog(record?.kind === 'builtin' ? record : null)
}

const emptyRecord: Omit<ModelRecord, 'id'> = {
  kind: 'uploaded',
  name: '',
  format: '',
  byteLength: 0,
  chunkCount: 0,
  parts: [],
  onboarded: false,
}

export function useCatalog(): ModelCatalog {
  const model = useModel((s) => s.model)
  const record = useModel((s) => s.record)
  return useMemo(() => catalogFor(model, record), [model, record])
}

export const currentCatalog = () => {
  const { model, record } = useModel.getState()
  return catalogFor(model, record)
}
