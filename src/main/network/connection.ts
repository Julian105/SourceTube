import type { Session } from 'electron'
import type { Settings } from '../../shared/settings'
import type { ConnectionStatus, PublicAddress } from '../../shared/types'
import { BlockedError, Gateway } from './gateway'
import { findRoute, interfaceAddress } from './health'
import type { Route } from './tunnel'
import { watchRoutes } from './vpn'

const CHECK_EVERY = 3000

/**
 * Decides how traffic leaves the app. Everything that touches the network goes
 * through the gateway: yt-dlp via proxyUrl(), Electron via attach().
 */
export class Connection {
  private gateway = new Gateway((key) => this.routeFor(key))
  private port = 0
  private route: Route | null = null
  private settings: Settings
  private current: ConnectionStatus
  private timer: NodeJS.Timeout | null = null
  private run = 0
  private checking = false
  private again = false
  private stopWatching: (() => void) | null = null

  /** onChange's second argument: existing connections were cut. */
  constructor(settings: Settings, private onChange: (status: ConnectionStatus, cut: boolean) => void) {
    this.settings = settings
    this.current = { mode: settings.connection, up: false, blocked: true, message: 'Checking the connection…' }
  }

  async start(): Promise<void> {
    this.port = await this.gateway.listen()
    await this.check()
  }

  async attach(session: Session): Promise<void> {
    await session.setProxy({ mode: 'fixed_servers', proxyRules: `http://127.0.0.1:${this.port}` })
    await session.closeAllConnections()
  }

  /** A different key means a different Tor circuit, and so usually a different address. */
  proxyUrl(key: string): string {
    return `http://${key}:x@127.0.0.1:${this.port}`
  }

  status(): ConnectionStatus {
    return this.current
  }

  assertUsable(): void {
    if (this.current.blocked) throw new BlockedError(this.current.message ?? 'The connection is down.')
  }

  async update(settings: Settings): Promise<void> {
    const keys = ['connection', 'torAddress', 'vpnInterface', 'proxyUrl', 'blockIfDown'] as const
    if (keys.every((key) => settings[key] === this.settings[key])) return
    this.settings = settings
    // Nothing may keep using the old way out, not even while the new one is being checked.
    this.route = null
    this.gateway.closeAll()
    this.set({ mode: settings.connection, up: false, blocked: true, message: 'Checking the connection…' }, true)
    await this.check()
  }

  async publicAddress(session: Session): Promise<PublicAddress> {
    this.assertUsable()
    const response = await session.fetch('https://check.torproject.org/api/ip', {
      cache: 'no-store', signal: AbortSignal.timeout(30_000)
    })
    if (!response.ok) throw new Error('The address check did not answer. Try again later.')
    const { IP, IsTor } = (await response.json()) as { IP: string; IsTor: boolean }
    return { ip: String(IP), isTor: Boolean(IsTor) }
  }

  stop(): void {
    this.run++
    if (this.timer) clearTimeout(this.timer)
    this.stopWatching?.()
    this.gateway.close()
  }

  /** For a VPN, the regular checks are only a safety net: changes on this machine are noticed at once. */
  private watch(): void {
    if (this.settings.connection !== 'vpn') {
      this.stopWatching?.()
      this.stopWatching = null
    } else this.stopWatching ??= watchRoutes(() => {
      if (this.checking) this.again = true // Changes come in bursts.
      else void this.check()
    }, () => (this.stopWatching = null))
  }

  private async check(): Promise<void> {
    const run = ++this.run
    if (this.timer) clearTimeout(this.timer)
    this.checking = true
    this.again = false
    this.watch()
    const { settings } = this
    let route: Route | null = null
    let message: string | null = null
    try {
      route = await findRoute(settings)
    } catch (error) {
      message = (error as Error).message
    }
    if (run !== this.run) return // Settings changed meanwhile.
    this.checking = false

    const up = route !== null
    if (!route && !settings.blockIfDown) route = { kind: 'direct' }
    const cut = JSON.stringify(route) !== JSON.stringify(this.route)
    this.route = route
    if (cut) this.gateway.closeAll()
    this.set({ mode: settings.connection, up, blocked: !route, message }, cut)
    if (settings.connection !== 'direct') this.timer = setTimeout(() => void this.check(), this.again ? 0 : CHECK_EVERY)
  }

  private set(status: ConnectionStatus, cut: boolean): void {
    const changed = JSON.stringify(status) !== JSON.stringify(this.current)
    this.current = status
    if (changed || cut) this.onChange(status, cut)
  }

  private routeFor(key: string): Route {
    const { route, settings } = this
    if (!route) throw new BlockedError()
    // Between two checks, make sure the VPN still has the address we are about to use.
    if (route.kind === 'bind' && interfaceAddress(settings.vpnInterface) !== route.address) {
      void this.check()
      throw new BlockedError()
    }
    // Tor gives each user name its own circuit.
    if (settings.connection === 'tor' && route.kind === 'socks') return { ...route, user: key, password: 'x' }
    return route
  }
}
