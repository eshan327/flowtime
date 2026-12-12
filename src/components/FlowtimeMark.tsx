export function FlowtimeMark({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 32 32">
      <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="2" />
      <path d="M16 16 29 3" stroke="currentColor" strokeLinecap="round" strokeWidth="2.4" />
    </svg>
  )
}
