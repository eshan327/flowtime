import { useCreateRecord } from './useCreateRecord'
import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useUser } from '@/context/UserContext'
import { queryKeys } from '@/lib/queryKeys'
import { commandFlowtime, readAllFlowtime } from '@/lib/flowtimeApi'
import type { TaskWithCategory } from '@/types'
import { usePollingInterval } from '@/hooks/usePollingInterval'
export interface TaskUpdate {
  id: string
  name?: string
  color?: string | null
  categoryId?: string | null
  completedAt?: string | null
  notes?: string | null
  due_date?: string | null
  priority?: string | null
  reference_url?: string | null
}
export function useTasks(status: 'active' | 'all' = 'active') {
  const { user } = useUser()
  const client = useQueryClient()
  const create = useCreateRecord<TaskWithCategory>('tasks', user?.id)
  const refetchInterval = usePollingInterval(120_000)
  const key = queryKeys.tasks(user?.id)
  const tasksQuery = useQuery({
    queryKey: status === 'active' ? key : [...key, 'all'],
    staleTime: 60_000,
    queryFn: ({ signal }) => readAllFlowtime<TaskWithCategory>('tasks', { status }, signal),
    enabled: !!user,
    refetchInterval,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  })
  const invalidateTasks = () => client.invalidateQueries({ queryKey: queryKeys.tasks(user?.id) })
  const invalidate = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.trash(user?.id) }),
      invalidateTasks(),
      client.invalidateQueries({ queryKey: queryKeys.sessions(user?.id) }),
    ])
  const mutate = async (operation: Record<string, unknown>) => {
    if (!user) throw new Error('Sign in to Flowtime.')
    const result = await commandFlowtime<{ items: TaskWithCategory[] }>('tasks', {
      operations: [operation],
    })
    return result.items[0]
  }
  const addTask = useMutation({
    mutationFn: ({
      name,
      categoryId,
      dueDate,
    }: {
      name: string
      categoryId: string | null
      dueDate?: string | null
    }) =>
      create({
        name,
        category_id: categoryId,
        ...(dueDate ? { due_date: dueDate } : {}),
      }),
    onSuccess: invalidateTasks,
  })
  const updateTask = useMutation({
    mutationFn: ({ id, categoryId, completedAt, ...changes }: TaskUpdate) =>
      mutate({
        action: 'update',
        id,
        ...changes,
        ...(categoryId !== undefined ? { category_id: categoryId } : {}),
        ...(completedAt !== undefined ? { completed: completedAt !== null } : {}),
      }).then(() => undefined),
    onSuccess: invalidate,
  })
  const deleteTask = useMutation({
    mutationFn: (id: string) => mutate({ action: 'trash', id }).then(() => undefined),
    onSuccess: invalidate,
  })
  const reorderTask = useMutation({
    mutationFn: ({ id, newPosition }: { id: string; newPosition: number }) =>
      mutate({ action: 'reorder', id, position: newPosition }).then(() => undefined),
    onSuccess: invalidateTasks,
  })
  const { activeTasks, completedTasks } = useMemo(() => {
    const tasks = tasksQuery.data ?? []
    if (status === 'active') return { activeTasks: tasks, completedTasks: [] }
    return {
      activeTasks: tasks.filter((t) => t.completed_at === null),
      completedTasks: tasks
        .filter((t) => t.completed_at !== null)
        .sort((a, b) => b.completed_at!.localeCompare(a.completed_at!)),
    }
  }, [tasksQuery.data, status])

  return {
    activeTasks,
    completedTasks,
    isLoading: tasksQuery.isLoading,
    error: tasksQuery.error,
    addTask,
    updateTask,
    deleteTask,
    reorderTask,
  }
}
