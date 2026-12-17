import { ChevronRight, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useUser } from '@/context/UserContext'
import { Button } from '@/components/ui/Button'
import { commandFlowtime, readAllFlowtime, readFlowtime } from '@/lib/flowtimeApi'
import { queryKeys } from '@/lib/queryKeys'
import type { Category, TaskWithCategory, Session } from '@/types'
import { usePollingInterval } from '@/hooks/usePollingInterval'
export function Trash() {
  const [open, setOpen] = useState(false)
  return (
    <details
      className="group w-full rounded-xl border border-surface-border-subtle bg-surface-panel/40"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex h-14 cursor-pointer list-none items-center gap-3 rounded-xl px-4 text-sm sm:text-base font-medium text-ink-secondary hover:bg-surface-hover/55 [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 group-open:rotate-90" />
        <Trash2 className="h-[18px] w-[18px]" />
        Trash
      </summary>
      {open ? <TrashContents /> : null}
    </details>
  )
}

function TrashContents() {
  const { user } = useUser()
  const client = useQueryClient()
  const refetchInterval = usePollingInterval(60_000)
  const query = useQuery({
    queryKey: queryKeys.trash(user?.id),
    queryFn: async ({ signal }) => {
      const revisions = await readFlowtime<Record<string, string>>('revisions', {}, signal)
      const [categories, tasks, sessions] = await Promise.all([
        readAllFlowtime<Category>('categories', { trash: 'only' }, signal),
        readAllFlowtime<TaskWithCategory>('tasks', { status: 'all', trash: 'only' }, signal),
        readAllFlowtime<Session>('sessions', { trash: 'only' }, signal),
      ])
      return { categories, tasks, sessions, revisions }
    },
    enabled: !!user,
    gcTime: 0,
    staleTime: 30_000,
    refetchInterval,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })
  const invalidateTrash = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.trash(user?.id) }),
      client.invalidateQueries({ queryKey: queryKeys.tasks(user?.id) }),
      client.invalidateQueries({ queryKey: queryKeys.categories(user?.id) }),
      client.invalidateQueries({ queryKey: queryKeys.sessions(user?.id) }),
    ])
  const emptyTrash = useMutation({
    mutationFn: (revisions: Record<string, string>) =>
      commandFlowtime('empty_trash', { confirmed: true, expected_revisions: revisions }),
    onError: () => client.invalidateQueries({ queryKey: queryKeys.trash(user?.id) }),
    onSuccess: invalidateTrash,
  })
  const restore = useMutation({
    mutationFn: ({ kind, id }: { kind: string; id: string }) =>
      commandFlowtime(kind, { operations: [{ action: 'restore', id }] }),
    onSuccess: invalidateTrash,
  })
  return (
    <div className="border-t border-surface-border-subtle px-4 py-4 text-sm text-ink-secondary [&_span]:break-words [&_span]:min-w-0 [&_button]:shrink-0">
      {query.data &&
      (query.data.categories.length > 0 ||
        query.data.tasks.length > 0 ||
        query.data.sessions.length > 0) ? (
        <Button
          className="mb-3 text-red-300"
          size="sm"
          disabled={restore.isPending || query.isFetching || !!query.error}
          loading={emptyTrash.isPending}
          onClick={() => {
            if (
              window.confirm(
                'Permanently delete everything in Trash, including tasks in trashed categories? This cannot be undone.'
              )
            ) {
              if (query.data) emptyTrash.mutate(query.data.revisions)
            }
          }}
        >
          Empty Trash
        </Button>
      ) : null}
      {query.isLoading ? <p>Loading…</p> : null}
      {query.error || restore.error || emptyTrash.error ? (
        <p role="alert">{(query.error ?? restore.error ?? emptyTrash.error)?.message}</p>
      ) : null}
      {query.data?.categories.map((c) => (
        <div key={c.id} className="flex items-center justify-between gap-3 py-2">
          <span>
            Category: {c.name}
            {c.archived_at ? ' (archived)' : ''}
          </span>
          <Button
            size="sm"
            loading={restore.isPending}
            disabled={emptyTrash.isPending}
            onClick={() => restore.mutate({ kind: 'categories', id: c.id })}
          >
            Restore
          </Button>
        </div>
      ))}
      {query.data?.tasks.map((t) => (
        <div key={t.id} className="flex items-center justify-between gap-3 py-2">
          <span>
            {t.name}
            {t.categories?.deleted_at ? ' (restore its category first)' : ''}
          </span>
          <Button
            size="sm"
            disabled={emptyTrash.isPending || !t.deleted_at || !!t.categories?.deleted_at}
            loading={restore.isPending}
            onClick={() => restore.mutate({ kind: 'tasks', id: t.id })}
          >
            Restore task
          </Button>
        </div>
      ))}
      {query.data?.sessions.map((s) => (
        <div key={s.id} className="flex items-center justify-between gap-3 py-2">
          <span>
            {s.task_name_snapshot ?? 'Session'} · {new Date(s.started_at).toLocaleString()}
          </span>
          <Button
            size="sm"
            loading={restore.isPending}
            disabled={emptyTrash.isPending}
            onClick={() => restore.mutate({ kind: 'sessions', id: s.id })}
          >
            Restore session
          </Button>
        </div>
      ))}
      {query.data &&
      !query.data.categories.length &&
      !query.data.tasks.length &&
      !query.data.sessions.length ? (
        <p className="text-sm text-ink-secondary">Trash is empty.</p>
      ) : null}
    </div>
  )
}
