import { useRef } from 'react'
import { commandFlowtime } from '@/lib/flowtimeApi'

// Preserve both IDs when a response is lost and the same form is resubmitted.
export function useCreateRecord<T>(resource: 'tasks' | 'categories', userId?: string) {
  const pending = useRef<{ key: string; id: string } | null>(null)
  return async (fields: Record<string, unknown>) => {
    if (!userId) throw new Error('Sign in to Flowtime.')
    const key = JSON.stringify([resource, userId, fields])
    if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() }
    const { id } = pending.current
    const result = await commandFlowtime<{ items: T[] }>(
      resource,
      { operations: [{ action: 'create', id, ...fields }] },
      id
    )
    if (pending.current?.id === id) pending.current = null
    return result.items[0]
  }
}
