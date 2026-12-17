import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Link2, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { useUser } from '@/context/UserContext'
import { supabase } from '@/lib/supabaseClient'

function redirectToClient(url: string) {
  const destination = new URL(url)
  if (
    destination.protocol !== 'https:' &&
    !(
      destination.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(destination.hostname)
    )
  ) {
    throw new Error('The connector must use an HTTPS or localhost callback.')
  }
  window.location.assign(destination.href)
}

export function ConnectionsPage() {
  const { user } = useUser()
  const [params] = useSearchParams()
  const authorizationId = params.get('authorization_id')
  const queryClient = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const signedIn = !!user && !user.is_anonymous
  const authorization = useQuery({
    queryKey: ['oauth-authorization', user?.id, authorizationId],
    enabled: signedIn && !!authorizationId,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId!)
      if (error) throw error
      return data
    },
  })
  const grants = useQuery({
    queryKey: ['oauth-grants', user?.id],
    enabled: signedIn && !authorizationId,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.auth.oauth.listGrants()
      if (error) throw error
      return data
    },
  })

  const access = useQuery({
    queryKey: ['agent-access', user?.id],
    enabled: signedIn,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('flowtime_access')
      if (error) throw error
      return data as unknown as { items: { client_id: string; approved: boolean }[] }
    },
  })
  async function setExpandedAccess(clientId: string, approve: boolean) {
    const { error } = await supabase.rpc('flowtime_access', { client: clientId, approve })
    if (error) throw error
    await queryClient.invalidateQueries({ queryKey: ['agent-access', user?.id] })
  }
  async function act(action: () => Promise<void>) {
    setPending(true)
    setMessage(null)
    try {
      await action()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not complete the request.')
    } finally {
      setPending(false)
    }
  }
  function signIn() {
    return act(async () => {
      const credentials = {
        provider: 'google' as const,
        options: { redirectTo: window.location.href },
      }
      const { error } = user?.is_anonymous
        ? await supabase.auth.linkIdentity(credentials)
        : await supabase.auth.signInWithOAuth(credentials)
      if (error) throw error
    })
  }
  function decide(approved: boolean) {
    return act(async () => {
      const { data, error } = approved
        ? await supabase.auth.oauth.approveAuthorization(authorizationId!, {
            skipBrowserRedirect: true,
          })
        : await supabase.auth.oauth.denyAuthorization(authorizationId!, {
            skipBrowserRedirect: true,
          })
      if (error) throw error
      if (approved && expanded && details) await setExpandedAccess(details.client.id, true)
      redirectToClient(data.redirect_url)
    })
  }

  const details = authorization.data && 'client' in authorization.data ? authorization.data : null
  const existingRedirect =
    authorization.data && 'redirect_url' in authorization.data
      ? authorization.data.redirect_url
      : null
  const error = authorization.error ?? grants.error

  return (
    <section className="mx-auto max-w-2xl space-y-6 text-sm leading-6 text-ink-secondary [overflow-wrap:anywhere]">
      <header className="space-y-2 border-b border-surface-border-subtle pb-5">
        <h1 className="page-title text-ink-primary">
          {authorizationId ? 'Connect to Flowtime' : 'Agent connections'}
        </h1>
        {signedIn && (
          <p>
            Signed in as <bdi className="text-ink-primary">{user.email}</bdi>
          </p>
        )}
      </header>
      {!signedIn ? (
        <>
          <p className="max-w-prose text-base leading-7">
            Sign in with the Google account you use for Flowtime to connect an assistant to your
            tasks and study history.
          </p>
          <Button
            onClick={signIn}
            loading={pending}
            variant="filled"
            size="lg"
            className="w-full sm:w-auto"
          >
            Sign in with Google
          </Button>
        </>
      ) : (
        <>
          {access.error && (
            <p role="alert" className="text-red-300">
              {access.error.message}
            </p>
          )}
          {(authorization.isFetching || grants.isFetching) && <Spinner />}
          {details && (
            <>
              <div className="space-y-3">
                <p className="text-base leading-7">
                  <strong className="font-semibold text-ink-primary">
                    <bdi>{details.client.name}</bdi>
                  </strong>{' '}
                  is requesting access to Flowtime.
                </p>
                <dl className="grid gap-y-1 rounded-xl border border-surface-border-subtle bg-surface-panel p-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-5 sm:gap-y-2">
                  <dt className="text-ink-tertiary">Client ID</dt>
                  <dd className="mb-2 font-mono text-[13px] leading-5 sm:mb-0">
                    {details.client.id}
                  </dd>
                  <dt className="text-ink-tertiary">Return address</dt>
                  <dd className="mb-2 font-mono text-[13px] leading-5 sm:mb-0">
                    <bdi dir="ltr">{details.redirect_uri}</bdi>
                  </dd>
                  <dt className="text-ink-tertiary">Identity scopes</dt>
                  <dd className="font-mono text-[13px] leading-5">{details.scope}</dd>
                </dl>
              </div>
              <div className="space-y-2">
                <h2 className="section-title text-ink-primary">Basic access</h2>
                <ul className="list-disc space-y-1 pl-5 marker:text-accent-primary">
                  <li>Read your tasks, categories, study history, timer snapshot, and settings.</li>
                  <li>Create, rename, move, complete, and reopen your tasks.</li>
                </ul>
              </div>
              <div className="border-y border-surface-border-subtle py-4">
                <label className="flex cursor-pointer items-start gap-3 py-1 font-medium text-ink-primary">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-accent-primary"
                    aria-describedby="expanded-control-description"
                    checked={expanded}
                    onChange={(e) => setExpanded(e.target.checked)}
                  />
                  Also approve expanded control
                </label>
                <p id="expanded-control-description" className="pl-8">
                  Expanded control additionally manages task/category trash and recovery, corrects
                  history, controls the timer, and updates synced settings.
                </p>
              </div>
              <p className="flex items-start gap-3">
                <ShieldAlert
                  aria-hidden="true"
                  className="mt-0.5 h-5 w-5 shrink-0 text-accent-warning"
                />
                <span>
                  <strong className="font-medium text-ink-primary">
                    Only approve a connection you started.
                  </strong>{' '}
                  Study history can reveal your routines. You can revoke access from Agent
                  connections in your account.
                </span>
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  onClick={() => decide(false)}
                  disabled={pending}
                  size="lg"
                  className="grow sm:grow-0"
                >
                  Deny
                </Button>
                <Button
                  onClick={() => decide(true)}
                  loading={pending}
                  variant="filled"
                  size="lg"
                  className="grow sm:grow-0"
                >
                  Allow access
                </Button>
              </div>
            </>
          )}
          {existingRedirect && (
            <Button
              loading={pending}
              variant="filled"
              size="lg"
              className="h-auto min-h-11 w-full py-2 sm:w-auto"
              onClick={() => act(async () => redirectToClient(existingRedirect))}
            >
              Continue to connected assistant
            </Button>
          )}
          {!authorizationId && grants.data && (
            <>
              {grants.data.length === 0 && (
                <div className="space-y-2 py-5 text-center sm:py-8">
                  <Link2 aria-hidden="true" className="mx-auto mb-3 h-7 w-7 text-accent-primary" />
                  <h2 className="section-title text-ink-primary">No assistants connected</h2>
                  <p>Start a connection from your assistant to review its request here.</p>
                </div>
              )}
              <div className="space-y-3 border-b border-surface-border-subtle pb-6">
                <h2 className="section-title text-ink-primary">How access works</h2>
                <p>
                  Expanded control lets an assistant manage task context, categories and Trash,
                  correct or manually add study history, control your timer, and update synced
                  settings. Enable it only for an assistant you trust with these changes.
                </p>
                <p>
                  Disabling expanded control blocks those operations immediately. Revoking also
                  stops token refresh. Basic access may remain usable until it expires.
                </p>
              </div>
              {grants.data.length > 0 && (
                <ul className="divide-y divide-surface-border-subtle">
                  {grants.data.map((grant) => {
                    const accessItem = access.data?.items.find(
                      (item) => item.client_id === grant.client.id
                    )
                    return (
                      <li key={grant.client.id} className="space-y-4 py-5 first:pt-0 last:pb-0">
                        <div className="space-y-1">
                          <h2 className="section-title text-ink-primary">
                            <bdi>{grant.client.name}</bdi>
                          </h2>
                          <p className="font-mono text-[13px] leading-5 text-ink-tertiary">
                            {grant.client.id}
                          </p>
                        </div>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <Button
                            size="lg"
                            className="h-auto min-h-11 py-2"
                            disabled={pending || !accessItem || access.isFetching}
                            onClick={() =>
                              void act(() =>
                                setExpandedAccess(grant.client.id, !accessItem?.approved)
                              )
                            }
                          >
                            {accessItem?.approved
                              ? 'Disable expanded control'
                              : 'Enable expanded control'}
                          </Button>
                          <Button
                            size="lg"
                            variant="ghost"
                            className="text-red-300 hover:bg-red-300/10 hover:text-red-200"
                            disabled={pending}
                            onClick={() =>
                              act(async () => {
                                await setExpandedAccess(grant.client.id, false)
                                const { error: revokeError } =
                                  await supabase.auth.oauth.revokeGrant({
                                    clientId: grant.client.id,
                                  })
                                if (revokeError) throw revokeError
                                await queryClient.invalidateQueries({
                                  queryKey: ['oauth-grants', user.id],
                                })
                              })
                            }
                          >
                            Revoke
                          </Button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}
      {(message || error) && (
        <p role="alert" className="text-red-300">
          {message ??
            'Connections are unavailable. The OAuth server may still need to be configured. Try again later.'}
        </p>
      )}
      <Link
        to="/"
        className="inline-flex min-h-11 items-center gap-2 rounded-md font-medium text-accent-primary hover:text-accent-primary-hover hover:underline"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        Back to timer
      </Link>
    </section>
  )
}
