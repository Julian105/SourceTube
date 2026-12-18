import { execFile } from 'node:child_process'
import { connect } from 'node:net'
import { networkInterfaces } from 'node:os'
import { promisify } from 'node:util'
import { parseHostPort, parseProxyUrl, type Settings } from '../../shared/settings'
import type { NetworkInterface } from '../../shared/types'
import { socksGreeting, type Route } from './tunnel'

const run = promisify(execFile)

/** Why the connection cannot be used, in words for the user. */
export class DownError extends Error {}

export function listInterfaces(): NetworkInterface[] {
  return Object.entries(networkInterfaces())
    .flatMap(([name, addresses]) => {
      const v4 = addresses?.find((a) => a.family === 'IPv4' && !a.internal)
      return v4 ? [{ name, address: v4.address, likelyVpn: /^(tun|tap|wg|ppp|proton|nord|mullvad|tailscale|vpn)|vpn/i.test(name) }] : []
    })
    .sort((a, b) => Number(b.likelyVpn) - Number(a.likelyVpn) || a.name.localeCompare(b.name))
}

export const interfaceAddress = (name: string): string | null =>
  listInterfaces().find((item) => item.name === name)?.address ?? null

/** Works out the way out for these settings, or throws DownError. Never falls back by itself. */
export async function findRoute(settings: Settings): Promise<Route> {
  switch (settings.connection) {
    case 'direct':
      return { kind: 'direct' }
    case 'tor': {
      const address = parseHostPort(settings.torAddress)
      if (!address) throw new DownError('The Tor address is not valid.')
      await reach(address, true, `Tor is not running at ${settings.torAddress}.`)
      return { kind: 'socks', ...address }
    }
    case 'proxy': {
      const url = parseProxyUrl(settings.proxyUrl)
      if (!url) throw new DownError('Enter the address of your proxy.')
      const socks = url.protocol !== 'http:'
      const address = { host: url.hostname.replace(/^\[|\]$/g, ''), port: Number(url.port || 80) }
      await reach(address, false, `The proxy at ${url.host} cannot be reached.`)
      const login = url.username
        ? { user: decodeURIComponent(url.username), password: decodeURIComponent(url.password) }
        : {}
      return { kind: socks ? 'socks' : 'http', ...address, ...login }
    }
    case 'vpn':
      return vpnRoute(settings.vpnInterface)
  }
}

async function reach(address: { host: string; port: number }, socks: boolean, message: string): Promise<void> {
  const signal = AbortSignal.timeout(4000)
  const socket = connect(address)
  try {
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', resolve).on('error', reject)
      signal.addEventListener('abort', () => reject(signal.reason as Error))
    })
    if (socks) await socksGreeting(socket, {}, signal)
  } catch {
    throw new DownError(message)
  } finally {
    socket.destroy()
  }
}

async function vpnRoute(name: string): Promise<Route> {
  if (!name) throw new DownError('Choose the network interface of your VPN.')
  const address = interfaceAddress(name)
  if (!address) throw new DownError(`The VPN is not connected (${name} is down).`)
  // Having an address is not enough: traffic must really be routed through the VPN.
  let device: string | undefined
  try {
    const { stdout } = await run('ip', ['-j', '-4', 'route', 'get', '1.1.1.1', 'from', address], { timeout: 4000 })
    device = (JSON.parse(stdout) as { dev?: string }[])[0]?.dev
  } catch {
    throw new DownError(`The VPN (${name}) has no route to the internet.`)
  }
  if (device !== name) throw new DownError(`Internet traffic is not going through ${name}, but through ${device ?? 'nothing'}.`)
  return { kind: 'bind', address }
}
