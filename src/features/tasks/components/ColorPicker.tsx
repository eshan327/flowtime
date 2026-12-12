import { useState } from 'react'
import { Check } from 'lucide-react'
import { Button } from '@/components/ui/Button'

interface ColorPickerProps {
  value: string
  onChange: (color: string) => void
}

export function ColorPicker({ value, onChange }: ColorPickerProps) {
  return (
    <label className="flex items-center gap-3 text-sm text-ink-secondary">
      <input
        aria-label="Choose color"
        className="h-11 w-16 cursor-pointer rounded-lg border border-surface-border bg-surface-sidebar p-1.5"
        onChange={(event) => onChange(event.target.value)}
        type="color"
        value={value}
      />
      <span className="font-mono text-xs uppercase tracking-wide">{value}</span>
    </label>
  )
}

// A native color picker can emit an input event for every step of a drag.
// Keep that preview local and commit the chosen color in one update.
export function SavedColorPicker({ value, onChange }: ColorPickerProps) {
  const [draft, setDraft] = useState(value)
  return (
    <div className="flex flex-wrap items-center gap-3">
      <ColorPicker value={draft} onChange={setDraft} />
      {draft !== value ? (
        <Button
          aria-label="Save color"
          title="Save color"
          className="h-11 w-11"
          variant="filled"
          size="icon"
          onClick={() => onChange(draft)}
        >
          <Check className="h-4 w-4" />
        </Button>
      ) : null}
    </div>
  )
}
