'use client'


import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { STORE_LABELS } from './CashOut'
import { downloadDraftSource } from './DraftChooser'
import { useInternalLanguage } from './InternalLanguage'
import { useNavigationProtection, useWorkTransitions } from './NavigationProtection'
import type { Json } from '@/lib/internal-tools/contracts'
import { saveDraft, type Draft } from '@/lib/internal-tools/drafts'

const small = 'min-h-11 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50'

/** The stored draft: the form plus the server record it became, so a reload cannot quietly save it twice. */
export type FormDraftPayload<F> = { form: F; savedId: string | null }

export type FormEditorProps<F> = {
  draft: Draft<FormDraftPayload<F>>
  /** Write the latest form to the device; false when storage refused it. */
  persist: (form: F) => boolean
  /** The server accepted this draft as record `id`. */
  markSaved: (id: string) => void
}

export function formDraftValidator<F>(validForm: (value: unknown) => value is F) {
  return (value: unknown): value is FormDraftPayload<F> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false
    const p = value as Record<string, unknown>
    return Object.keys(p).length === 2 && validForm(p.form) && (p.savedId === null || (typeof p.savedId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(p.savedId)))
  }
}

/**
 * Device autosave and leave-page protection for one open form draft.
 * Saved drafts stay on the device (no disposal until DEC-03) and remember their record, so resuming one warns first.
 */
export default function FormDraftWorkspace<F extends Json>({ initialDraft, validateForm, onActiveChange, onClose, busy = false, children }: {
  initialDraft: Draft<FormDraftPayload<F>>
  validateForm: (value: unknown) => value is F
  onActiveChange?: (draft: Draft<FormDraftPayload<F>> | null) => void
  /** Runs only after the draft is safely on the device. */
  onClose: () => void
  busy?: boolean
  children: (props: FormEditorProps<F>) => React.ReactNode
}) {
  type T = FormDraftPayload<F>
  const validate = useMemo(() => formDraftValidator(validateForm), [validateForm])
  const { t } = useInternalLanguage()
  const [active, setActive] = useState<Draft<T> | null>(null)
  const activeRef = useRef<Draft<T> | null>(null)
  const [storageFailed, setStorageFailed] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const transitions = useWorkTransitions()

  const write = useCallback((payload: T): boolean => {
    const current = activeRef.current
    if (!current) return false
    // A device clock can be corrected backwards; a draft dated before its own creation would be refused.
    const now = new Date().toISOString()
    const draft = { ...current, updatedAt: now < current.createdAt ? current.createdAt : now, payload }
    activeRef.current = draft
    setActive(draft)
    try {
      const saved = saveDraft(localStorage, draft, validate).state === 'saved'
      setStorageFailed(!saved)
      if (saved) setLastSavedAt(draft.updatedAt)
      return saved
    } catch {
      setStorageFailed(true)
      return false
    }
  }, [validate])
  const persist = useCallback((form: F) => {
    setDirty(true)
    // Editing a draft that was already saved starts a new record; the saved one never changes.
    return write({ form, savedId: null })
  }, [write])
  const markSaved = useCallback((id: string) => {
    if (activeRef.current) write({ form: activeRef.current.payload.form, savedId: id })
    setDirty(false)
  }, [write])

  useNavigationProtection({ busy, dirty: !!active && dirty && !active.payload.savedId, deviceSaved: !storageFailed,
    checkpoint: () => !activeRef.current || write(activeRef.current.payload),
    leave: () => { activeRef.current = null; setActive(null); setDirty(false) } })


  useEffect(() => { onActiveChange?.(active) }, [active,onActiveChange])
  useEffect(() => {
    activeRef.current = initialDraft
    write(initialDraft.payload)
    setDirty(false)
    // Only a different draft may replace the open one; rerunning for a new `write` would undo typing.
  }, [initialDraft])  // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => {
    const current = activeRef.current
    if (current && !write(current.payload)) return
    activeRef.current = null
    setActive(null)
    setDirty(false)
    onClose()
  }

  if (active) {
    return (
      <>
        <div className="max-w-[8.5in] mx-auto mb-4 border border-gray-200 bg-gray-50 p-3 print:hidden">
          <p className="break-words text-sm font-medium text-gray-900">{t('drafts.active', { store: STORE_LABELS[active.context.storeId], date: active.context.businessDate!, preparer: active.preparer })}</p>
          <p role="status" aria-live="polite" className="text-sm text-gray-700">
            {active.payload.savedId ? `✓ ${t('formDrafts.saved')}` : storageFailed ? `✕ ${t('drafts.storageUnavailable')}` : lastSavedAt ? `✓ ${t('drafts.savedAt', { time: new Date(lastSavedAt).toLocaleTimeString() })}` : `! ${t('common.unsaved')}`}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => void transitions.change(close)} className={small}>{t('drafts.change')}</button>
            <button type="button" onClick={() => downloadDraftSource(JSON.stringify(activeRef.current, null, 2))} className="min-h-11 px-3 py-2 text-sm text-red-700 underline">{t('drafts.downloadCurrent')}</button>
          </div>
        </div>
        {children({ draft: active, persist, markSaved })}
      </>
    )
  }
  return null
}
