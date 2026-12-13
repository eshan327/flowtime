// Bound the whole operation, including time waiting for a refreshed auth token.
export async function withRequestTimeout<T>(
  request: (signal: AbortSignal) => PromiseLike<T>,
  parent?: AbortSignal
): Promise<T> {
  parent?.throwIfAborted()
  const controller = new AbortController()
  const { signal } = controller
  let timeout: ReturnType<typeof setTimeout> | undefined
  let abort: (() => void) | undefined
  try {
    return await Promise.race([
      Promise.resolve().then(() => {
        signal.throwIfAborted()
        return request(signal)
      }),
      new Promise<never>((_, reject) => {
        const stop = (reason: unknown) => {
          reject(reason)
          controller.abort(reason)
        }
        abort = () => stop(parent?.reason)
        parent?.addEventListener('abort', abort, { once: true })
        timeout = setTimeout(
          () => stop(new Error('Connection timed out. Check your connection and retry.')),
          15000
        )
      }),
    ])
  } finally {
    clearTimeout(timeout)
    if (abort) parent?.removeEventListener('abort', abort)
  }
}
