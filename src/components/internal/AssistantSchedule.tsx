'use client'

import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import type { AssistantOp, BuildRequest } from '@/lib/scheduler/assistant'
import type { BuildPreview } from '@/lib/scheduler/make'
import type { RepairInput } from '@/lib/scheduler/repair'

/** The draft a station shares with the chat. The chat can only change it through apply, like any manual edit. */
export type ScheduleSource = {
  station: string
  stationName: string
  weekStart: string
  /** Changes whenever the draft or its rules do, but not when the manager switches tools. */
  draftKey: string
  input: RepairInput
  colors: ReadonlyMap<string, string>
  /** True while this station is on screen. Suggestions can be applied only then. */
  active: boolean
  disabled: boolean
  apply: (ops: AssistantOp[]) => void
  record: (employeeId: string, date: string) => void
  /** Time-off approvals couldn't be checked with the server, so one may be missing. */
  requestsUnconfirmed: boolean
  /** Builds the week without changing the draft. No AI is involved. */
  previewBuild: (request: BuildRequest) => Promise<BuildPreview>
  /** Replaces the draft with a preview, as one Undo step. */
  applyBuild: (preview: Extract<BuildPreview, { status: 'ready' }>) => void
}
type Snapshot = { sources: ReadonlyMap<string, ScheduleSource>; latest: string | null }

class ScheduleSources {
  private snapshot: Snapshot = { sources: new Map(), latest: null }
  private listeners = new Set<() => void>()
  get = () => this.snapshot
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  set(station: string, source: ScheduleSource | null) {
    const sources = new Map(this.snapshot.sources)
    if (source) sources.set(station, source)
    else if (!sources.delete(station)) return
    this.snapshot = { sources, latest: source?.active ? station : this.snapshot.latest }
    this.listeners.forEach(listener => listener())
  }
}
const Context = createContext(new ScheduleSources())

export function AssistantScheduleProvider({ children }: { children: ReactNode }) {
  const [sources] = useState(() => new ScheduleSources())
  return <Context.Provider value={sources}>{children}</Context.Provider>
}

/** Every station opened this visit, and the one on screen most recently. */
export function useScheduleSources() {
  const sources = useContext(Context)
  return useSyncExternalStore(sources.subscribe, sources.get, sources.get)
}

/** Shares a station's draft with the chat. Pass null until it has loaded. */
export function useShareSchedule(station: string, source: ScheduleSource | null) {
  const sources = useContext(Context)
  const latest = useRef(source)
  latest.current = source
  useEffect(() => {
    sources.set(station, source && {
      ...source,
      apply: ops => latest.current?.apply(ops),
      record: (employeeId, date) => latest.current?.record(employeeId, date),
      previewBuild: async request => latest.current?.previewBuild(request) ?? { status: 'failed', reasons: [{ code: 'stale' }] },
      applyBuild: preview => latest.current?.applyBuild(preview),
    })
  }, [sources, station, !source, source?.draftKey, source?.active, source?.disabled, source?.stationName, source?.requestsUnconfirmed])
  useEffect(() => () => sources.set(station, null), [sources, station])
}
