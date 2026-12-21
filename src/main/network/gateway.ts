import { createServer, type Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { openTunnel, type Route } from './tunnel'

/** The only places the app has any business talking to. */
const ALLOWED = [
  'youtube.com', 'youtu.be', 'youtube-nocookie.com', 'googlevideo.com', 'ytimg.com', 'ggpht.com',
  'google.com', 'googleapis.com', 'googleusercontent.com', 'check.torproject.org'
]
export const isAllowed = (host: string): boolean =>
  ALLOWED.some((domain) => host === domain || host.endsWith(`.${domain}`))

/**
 * A small proxy on this machine that all app traffic passes through, so that
 * one place decides which way it leaves, and can cut it off.
 * The user name a client logs in with ("key") identifies one task.
 */
export class Gateway {
  private server: Server
  private open = new Set<Socket>()
  /** The open ones that lead out of this machine. */
  private outside = new Set<Socket>()
  private pending = new Set<AbortController>()
  /** YouTube ties video links to one address, so a task must not switch between IPv4 and IPv6. */
  private families = new Map<string, 4 | 6>()

  constructor(
    private route: (key: string) => Route,
    private allowed: (host: string) => boolean = isAllowed
  ) {
    // Plain HTTP is refused: everything the app needs is HTTPS.
    this.server = createServer((_request, response) => response.writeHead(403).end())
    this.server.on('connect', (request, client, head) => {
      void this.connect(request.url ?? '', request.headers['proxy-authorization'], client as Socket, head)
    })
    this.server.on('clientError', (_error, socket) => socket.destroy())
  }

  async listen(): Promise<number> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject).listen(0, '127.0.0.1', resolve)
    })
    return (this.server.address() as AddressInfo).port
  }

  /** Cuts every connection, finished or still being set up. */
  closeAll(): void {
    for (const controller of this.pending) controller.abort()
    // Without the usual goodbye: the system would repeat that for minutes, over whatever network is left.
    for (const socket of this.outside) socket.resetAndDestroy()
    for (const socket of this.open) socket.destroy()
    this.families.clear()
  }

  close(): void {
    this.closeAll()
    this.server.close()
  }

  private async connect(target: string, auth: string | undefined, client: Socket, head: Buffer): Promise<void> {
    const refuse = (status: string): void => {
      if (client.writable) client.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`)
    }
    client.on('error', () => client.destroy())
    const match = /^([a-z\d.-]+):(\d+)$/i.exec(target)
    const host = match?.[1]?.toLowerCase() ?? ''
    const port = Number(match?.[2])
    if (!match || port !== 443 && this.allowed === isAllowed || !this.allowed(host)) return refuse('403 Forbidden')

    const key = Buffer.from(auth?.replace(/^Basic /i, '') ?? '', 'base64').toString().split(':')[0] || 'app'
    const controller = new AbortController()
    this.pending.add(controller)
    client.once('close', () => controller.abort())
    try {
      let route = this.route(key)
      if (route.kind === 'direct') route = { ...route, family: this.families.get(key) }
      const remote = await openTunnel(route, host, port, controller.signal)
      if (controller.signal.aborted) {
        remote.destroy()
        return
      }
      if (route.kind === 'direct' && key !== 'app') {
        this.families.set(key, remote.remoteFamily === 'IPv6' ? 6 : 4)
        if (this.families.size > 500) this.families.delete(this.families.keys().next().value!)
      }
      this.join(client, remote, head)
    } catch (error) {
      refuse(error instanceof BlockedError ? '503 Blocked' : '502 Bad Gateway')
      if (controller.signal.aborted) client.destroy()
    } finally {
      this.pending.delete(controller)
    }
  }

  private join(client: Socket, remote: Socket, head: Buffer): void {
    for (const [socket, other] of [[client, remote], [remote, client]] as const) {
      this.open.add(socket)
      socket.once('close', () => {
        this.open.delete(socket)
        other.destroy()
      })
    }
    this.outside.add(remote)
    remote.once('close', () => this.outside.delete(remote))
    client.write('HTTP/1.1 200 Connection established\r\n\r\n')
    if (head.length) remote.write(head)
    client.pipe(remote)
    remote.pipe(client)
  }
}

/** Thrown instead of connecting while the chosen connection is down. */
export class BlockedError extends Error {}
