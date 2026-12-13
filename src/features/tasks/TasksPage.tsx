import { useCallback, useState } from 'react'
import { Spinner } from '@/components/ui/Spinner'
import { AddCategoryForm } from '@/features/tasks/components/AddCategoryForm'
import { CategoryTabs } from '@/features/tasks/components/CategoryTabs'
import { TaskList } from '@/features/tasks/components/TaskList'
import { useCategories } from '@/features/tasks/hooks/useCategories'
import { useTasks } from '@/features/tasks/hooks/useTasks'
import { getErrorMessage } from '@/lib/errorMessages'

export function TasksPage() {
  const [activeTab, setActiveTab] = useState('all')
  const [isAddCategoryOpen, setIsAddCategoryOpen] = useState(false)

  const {
    categories,
    isLoading: categoriesLoading,
    error: categoriesError,
    addCategory,
    updateCategory,
    deleteCategory,
    reorderCategory,
  } = useCategories()

  const {
    activeTasks,
    isLoading: tasksLoading,
    error: tasksError,
    addTask,
    updateTask,
    deleteTask,
    reorderTask,
  } = useTasks()

  const changeTask = updateTask.mutateAsync
  const completeTask = useCallback(
    (id: string) => changeTask({ id, completedAt: new Date().toISOString() }),
    [changeTask]
  )
  const resolvedActiveTab =
    activeTab !== 'all' && !categories.some((category) => category.id === activeTab)
      ? 'all'
      : activeTab

  const isLoading = categoriesLoading || tasksLoading
  const error = categoriesError ?? tasksError

  if (isLoading) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Spinner />
      </div>
    )
  }

  if (error) {
    return (
      <section className="rounded-xl bg-surface-panel p-6">
        <p className="text-sm text-red-300">
          {getErrorMessage(error, 'Unable to load tasks right now.')}
        </p>
      </section>
    )
  }

  return (
    <section className="space-y-5 sm:space-y-6">
      <div>
        <CategoryTabs
          activeTab={resolvedActiveTab}
          categories={categories}
          onAddCategory={() => setIsAddCategoryOpen(true)}
          onArchiveCategory={async (id) => {
            await updateCategory.mutateAsync({ id, archivedAt: new Date().toISOString() })
            if (resolvedActiveTab === id) setActiveTab('all')
          }}
          onChangeTab={setActiveTab}
          onDeleteCategory={async (id) => {
            await deleteCategory.mutateAsync(id)
            if (resolvedActiveTab === id) setActiveTab('all')
          }}
          onRecolorCategory={(id, color) => updateCategory.mutateAsync({ id, color })}
          onRenameCategory={(id, name) => updateCategory.mutateAsync({ id, name })}
          onReorderCategory={(id, newPosition) => reorderCategory.mutateAsync({ id, newPosition })}
        />
      </div>

      <TaskList
        activeTab={resolvedActiveTab}
        categories={categories}
        onAddTask={addTask.mutateAsync}
        onCompleteTask={completeTask}
        onDeleteTask={deleteTask.mutateAsync}
        onMoveTask={changeTask}
        onReorderTask={reorderTask.mutateAsync}
        onUpdateTask={updateTask.mutateAsync}
        tasks={activeTasks}
      />

      <AddCategoryForm
        isOpen={isAddCategoryOpen}
        onClose={() => setIsAddCategoryOpen(false)}
        onCreate={async (payload) => {
          const category = await addCategory.mutateAsync(payload)
          setActiveTab(category.id)
        }}
      />
    </section>
  )
}
