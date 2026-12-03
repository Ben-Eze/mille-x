// P8.3 · the embedded claude.ai page: back, forward, reload, new chat, and sign out to switch accounts.
import { useStore } from '@/state/store'

export const CLAUDE_HOME = 'https://claude.ai/new'
/** claude.ai's own data. Signing out of these alone leaves every other sign-in (Browser, Overleaf) as it is. */
const CLAUDE_SITES = ['claude.ai', 'anthropic.com']
/** The sign-in pages that remember which account you used last (university SSO, Microsoft, Google). */
const SSO_SITES = ['login.microsoftonline.com', 'login.microsoft.com', 'login.live.com', 'live.com', 'accounts.google.com', 'google.com']

const send = (ch: string, id: string, ...a: unknown[]): void => window.millex?.send(ch, id, ...a)
export const webBack = (id: string): void => send('view:back', id)
export const webForward = (id: string): void => send('view:forward', id)
export const webReload = (id: string): void => send('view:reload', id)
export const webNewChat = (id: string): void => send('view:navigate', id, CLAUDE_HOME)

/** Sign out of claude.ai (and with `sso`, of the Microsoft / Google sign-in too) and open the login page. */
export async function webSignOut(id: string, sso = false): Promise<void> {
  const toast = useStore.getState().toast
  if (!window.millex) return
  useStore.getState().setPane('claude', { tab: 'web' })
  await window.millex.invoke('view:signOut', id, sso ? [...CLAUDE_SITES, ...SSO_SITES] : CLAUDE_SITES, 'https://claude.ai/login')
  toast(sso ? 'Signed out of claude.ai and the Microsoft / Google sign-in · the Browser may ask you to sign in again' : 'Signed out of claude.ai · sign in with any account', 'ok')
}
