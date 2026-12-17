import type { Database } from '@/types/supabase'

export type Category = Database['public']['Tables']['categories']['Row']
export type Task = Database['public']['Tables']['tasks']['Row']
export type Session = Database['public']['Tables']['sessions']['Row']

export type TimeRange = 'day' | 'week' | 'month' | 'year'

export type TaskCategorySummary = Pick<
  Category,
  'id' | 'name' | 'color' | 'archived_at' | 'deleted_at'
>

export interface TaskWithCategory extends Task {
  categories: Category | null
}

export type SessionWithTask = Session & {
  tasks:
    | (Pick<Task, 'id' | 'name' | 'color' | 'category_id'> & {
        categories: TaskCategorySummary | null
      })
    | null
}

export interface CategorySeconds {
  categoryId: string | null
  categoryName: string
  color: string
  seconds: number
}

export interface DaySummary {
  date: string
  totalSeconds: number
  byCategory: CategorySeconds[]
}

export interface HeatmapDay {
  date: string
  totalSeconds: number
  dominantColor: string | null
  byCategory: CategorySeconds[]
}
