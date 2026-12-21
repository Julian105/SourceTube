import { execFile, spawn } from 'node:child_process'
import { Resolver } from 'node:dns/promises'
import { isIPv4 } from 'node:net'
import { promisify } from 'node:util'

const run = promisify(execFile)

// A connection from the VPN's address can still leave through another network, if the routes say so.
// So each destination is checked right before it is used.

/** The network that traffic from this address to that one leaves through. Throws if there is no way. */
export async function deviceFor(to: string, from: string): Promise<string | undefined> {
  const { stdout } = await run('ip', ['-j', '-4', 'route', 'get', to, 'from', from], { timeout: 4000 })
  return (JSON.parse(stdout) as { dev?: string }[])[0]?.dev
}

export const goesThrough = async (device: string, to: string, from: string): Promise<boolean> =>
  (await deviceFor(to, from).catch(() => undefined)) === device

/** Quad9, a non-profit. Used when the system's DNS servers are outside the VPN, which would tell your provider the sites. */
export const OTHER_DNS = ['9.9.9.9', '149.112.112.112']

/** The system's DNS servers inside the VPN, or else others that are reached through it. */
export async function dnsServers(system: string[], inVpn: (server: string) => Promise<boolean>): Promise<string[]> {
  const inside = async (servers: string[]): Promise<string[]> => {
    const usable = await Promise.all(servers.map((server) => isIPv4(server) && inVpn(server)))
    return servers.filter((_, i) => usable[i])
  }
  const own = await inside(system)
  return own.length ? own : inside(OTHER_DNS)
}

/** Looks a name up through the VPN. The system's own lookup may go anywhere. */
export async function lookUp(host: string, device: string, address: string, signal: AbortSignal): Promise<string[]> {
  if (isIPv4(host)) return [host]
  const resolver = new Resolver({ timeout: 3000, tries: 2 }) // A new one, because the system's servers change with the VPN.
  const servers = await dnsServers(resolver.getServers(), (server) => goesThrough(device, server, address))
  signal.throwIfAborted()
  if (!servers.length) throw new Error('No DNS server can be reached through the VPN.')
  resolver.setServers(servers)
  resolver.setLocalAddress(address)
  const cancel = (): void => resolver.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    return await resolver.resolve4(host)
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

/** Reports every change of addresses, routes and network devices at once. onEnd: it stopped by itself. Returns how to stop it. */
export function watchRoutes(onChange: () => void, onEnd: () => void): () => void {
  const child = spawn('ip', ['monitor', 'link', 'address', 'route', 'rule'], { stdio: ['ignore', 'pipe', 'ignore'] })
  let stopped = false
  const ended = (): void => {
    if (!stopped) onEnd()
    stopped = true
  }
  child.stdout.on('data', () => !stopped && onChange())
  child.on('error', ended).on('close', ended)
  return () => {
    stopped = true
    child.kill()
  }
}
