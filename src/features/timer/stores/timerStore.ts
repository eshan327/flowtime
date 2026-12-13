import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'

export type TimerPhase = 'idle' | 'working' | 'breaking' | 'done'

export const MAX_SESSION_SECONDS = 6 * 60 * 60

export interface TimerState {
  runId: string | null
  runStartedAt: string | null
  segmentStartedAt: string | null
  completedWorkSeconds: number
  runBreakDivisor: number | null
  protocolVersion: number
  updatedAt: string | null
  sessionId: string | null
  syncRevision: string | null
  syncPending: boolean
  ownerUserId: string | null
  phase: TimerPhase
  workSeconds: number
  breakEndAt: Date | null
  breakTotal: number
  startedAt: Date | null
  selectedTaskId: string | null
  selectedTaskName: string | null
  selectedTaskColor: string | null
  selectedCategoryId: string | null
  selectedCategoryName: string | null
  selectedCategoryColor: string | null
  runawayDetected: boolean
  clearUserState: () => void
}

export function createInitialTimerState() {
  return {
    runId: null as string | null,
    runStartedAt: null as string | null,
    segmentStartedAt: null as string | null,
    completedWorkSeconds: 0,
    runBreakDivisor: null as number | null,
    protocolVersion: 0,
    updatedAt: null as string | null,
    sessionId: null,
    syncRevision: null,
    syncPending: false,
    ownerUserId: null,
    phase: 'idle' as TimerPhase,
    workSeconds: 0,
    breakEndAt: null as Date | null,
    breakTotal: 0,
    startedAt: null as Date | null,
    selectedTaskId: null,
    selectedTaskName: null,
    selectedTaskColor: null,
    selectedCategoryId: null,
    selectedCategoryName: null,
    selectedCategoryColor: null,
    runawayDetected: false,
  }
}

// Persist actions immediately, but skip writes when only the derived clock changes.
let lastPersistedTimer: string | null = null
const timerStorage = {
  getItem: (name: string) => localStorage.getItem(name),
  setItem: (name: string, value: string) => {
    if (value === lastPersistedTimer) return
    localStorage.setItem(name, value)
    lastPersistedTimer = value
  },
  removeItem: (name: string) => {
    localStorage.removeItem(name)
    lastPersistedTimer = null
  },
}

export const useTimerStore = create<TimerState>()(
  persist(
    // Transitions are handled by the command queue. The store persists its snapshots.
    (set) => ({
      ...createInitialTimerState(),
      clearUserState: () => set(createInitialTimerState()),
    }),
    {
      name: 'flowtime-timer-state',
      version: 1,
      partialize: (state) => ({
        ...state,
        workSeconds: state.phase === 'working' ? 0 : state.workSeconds,
      }),
      merge: (persisted, current) => {
        const state = { ...current, ...(persisted as Partial<TimerState>) }
        if (state.startedAt && !state.sessionId) state.sessionId = crypto.randomUUID()
        if (state.phase === 'working' && state.startedAt) {
          state.workSeconds = Math.max(
            0,
            Math.floor((Date.now() - state.startedAt.getTime()) / 1000)
          )
        }
        return state
      },
      storage: createJSONStorage(() => timerStorage, {
        reviver: (key, value) => {
          if ((key === 'startedAt' || key === 'breakEndAt') && typeof value === 'string') {
            const date = new Date(value)
            return Number.isNaN(date.getTime()) ? null : date
          }

          return value
        },
      }),
    }
  )
)
