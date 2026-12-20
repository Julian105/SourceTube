import type { ConnectionStatus } from '../../shared/types'

/** What the shield in the side bar says. It is filled only while a VPN, Tor or a proxy is really in use. */
export function connectionState({ mode, up, blocked }: ConnectionStatus): { kind: 'up' | 'tor' | 'down' | 'plain'; text: string; filled: boolean } {
  if (blocked) return { kind: 'down', text: 'Blocked', filled: false }
  if (!up) return { kind: 'down', text: 'Down, using direct', filled: false }
  if (mode === 'direct') return { kind: 'plain', text: 'No VPN or Tor', filled: false }
  return { kind: mode === 'tor' ? 'tor' : 'up', text: 'Connected', filled: true }
}
