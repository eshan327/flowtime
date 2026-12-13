export function startVisiblePolling(refresh: () => void, delay: number, resumeAfter = 0) {
  let interval: number | undefined
  let lastRefresh = -Infinity
  const pause = () => {
    window.clearInterval(interval)
    interval = undefined
  }
  const poll = () => {
    if (document.visibilityState !== 'visible' || navigator.onLine === false) return pause()
    lastRefresh = performance.now()
    refresh()
  }
  const resume = (event?: Event) => {
    // A single navigation can fire pageshow, visibilitychange and focus together.
    if (document.visibilityState !== 'visible' || navigator.onLine === false) return pause()
    const elapsed = performance.now() - lastRefresh
    if (interval !== undefined && elapsed < Math.max(1000, resumeAfter)) return
    pause()
    interval = window.setInterval(poll, delay)
    if (event?.type === 'online' || elapsed >= resumeAfter) poll()
  }
  document.addEventListener('visibilitychange', resume)
  window.addEventListener('pageshow', resume)
  window.addEventListener('focus', resume)
  window.addEventListener('online', resume)
  window.addEventListener('offline', pause)
  resume()
  return {
    setDelay(next: number) {
      if (delay === next) return
      delay = next
      if (interval === undefined) return
      pause()
      interval = window.setInterval(poll, delay)
    },
    stop() {
      pause()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('pageshow', resume)
      window.removeEventListener('focus', resume)
      window.removeEventListener('online', resume)
      window.removeEventListener('offline', pause)
    },
  }
}
