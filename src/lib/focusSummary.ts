import { readFlowtime } from './flowtimeApi'
import type { Json } from '@/types/supabase'
export interface SnapshotCategory {
  category_id: string | null
  category_name: string | null
  color: string | null
  work_seconds: number
  session_count: number
}
export interface SnapshotTask {
  task_id: string | null
  task_name: string | null
  category_id: string | null
  category_name: string | null
  color: string | null
  work_seconds: number
  session_count: number
}
export interface FocusDay {
  date: string
  work_seconds: number
  by_category: SnapshotCategory[]
}
export interface FocusSummary {
  from: string
  to: string
  timezone: string
  session_count: number
  work_seconds: number
  current_streak: number
  longest_streak: number
  by_task_snapshot: SnapshotTask[]
  by_category_snapshot: SnapshotCategory[]
  by_day: FocusDay[]
  by_hour: FocusDay[]
  next_cursor: Json | null
}
export async function fetchFocusSummary(input: Record<string, unknown>, signal?: AbortSignal) {
  let summary: FocusSummary | null = null,
    cursor: Json | null = null
  do {
    const page: FocusSummary = await readFlowtime<FocusSummary>(
      'summary',
      {
        ...input,
        limit: 100,
        ...(cursor ? { cursor } : {}),
      },
      signal
    )
    if (!summary) summary = page
    else {
      summary.by_task_snapshot.push(...page.by_task_snapshot)
      summary.by_category_snapshot.push(...page.by_category_snapshot)
      summary.by_day.push(...page.by_day)
    }
    cursor = page.next_cursor
  } while (cursor)
  return summary!
}

// Summary pages share one cursor for days, categories and tasks. A short day page
// finishes the heatmap even if more task breakdown pages are available.
export async function fetchActivityDays(input: Record<string, unknown>, signal?: AbortSignal) {
  const days: FocusDay[] = []
  let cursor: Json | null = null
  const limit = 100
  do {
    const page: FocusSummary = await readFlowtime<FocusSummary>(
      'summary',
      { ...input, limit, ...(cursor ? { cursor } : {}) },
      signal
    )
    days.push(...page.by_day)
    if (page.by_day.length < limit) break
    cursor = page.next_cursor
  } while (cursor)
  return days
}
