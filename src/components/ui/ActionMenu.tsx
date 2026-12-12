import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Button } from './Button'

interface ActionMenuProps {
  trigger: ComponentProps<typeof Button>
  children: ReactNode
  align?: 'left' | 'right'
}

export function ActionMenu({ trigger, children, align = 'right' }: ActionMenuProps) {
  const [placement, setPlacement] = useState<'above' | 'below' | null>(null)
  const open = placement !== null
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const dismissOutside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setPlacement(null)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPlacement(null)
        root.current?.querySelector('button')?.focus()
      }
    }
    document.addEventListener('pointerdown', dismissOutside)
    document.addEventListener('focusin', dismissOutside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismissOutside)
      document.removeEventListener('focusin', dismissOutside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div className="relative" ref={root}>
      <Button
        {...trigger}
        aria-expanded={open}
        onClick={(event) => {
          const { top, bottom } = event.currentTarget.getBoundingClientRect()
          const spaceBelow = window.innerHeight - bottom
          setPlacement(open ? null : spaceBelow < 120 && top > spaceBelow ? 'above' : 'below')
        }}
      />
      {open && (
        <div
          className={`absolute ${placement === 'above' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} z-30 min-w-36 rounded-xl border border-surface-border bg-surface-panel p-1 shadow-xl ${align === 'left' ? 'left-0' : 'right-0'}`}
          onClick={(event) => {
            if ((event.target as HTMLElement).closest('button')) setPlacement(null)
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}
