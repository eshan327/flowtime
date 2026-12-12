import { Component, type ReactNode } from 'react'

interface AppErrorBoundaryProps {
  children: ReactNode
}

interface AppErrorBoundaryState {
  hasError: boolean
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  constructor(props: AppErrorBoundaryProps) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true }
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children
    }

    return (
      <main className="flex min-h-svh items-center justify-center bg-surface-page px-6 text-ink-primary">
        <section className="w-full max-w-md rounded-xl bg-surface-panel p-8">
          <h1 className="section-title">Something went wrong</h1>
          <p className="mt-3 text-sm text-ink-secondary">Reload Flowtime to try again.</p>
          <button
            className="mt-6 inline-flex h-10 items-center justify-center rounded-lg border border-accent-primary bg-accent-primary px-4 text-sm text-surface-sidebar transition hover:bg-accent-primary-hover"
            onClick={() => {
              if (typeof window !== 'undefined') {
                window.location.reload()
              }
            }}
            type="button"
          >
            Reload app
          </button>
        </section>
      </main>
    )
  }
}
