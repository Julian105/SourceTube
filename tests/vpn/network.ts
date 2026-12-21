// A pretend computer with a VPN and a home network, in a namespace of its own (npm run test:vpn).
// "vpn0" leads to a server in a second namespace. "home0" leads nowhere, and everything sent there is recorded.
import { execSync, spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const sh = (command: string): string => execSync(command, { encoding: 'utf8' })

export const VPN_ADDRESS = '10.9.0.2'
export const VPN_DNS = '10.9.0.1'
export const HOME_DNS = '192.168.7.1'

// Answers on port 443 with the address it sees, then keeps sending. Its DNS knows two names.
const SERVER = `
  require('net').createServer(s=>{s.on('error',()=>{});s.write('from '+s.remoteAddress+' ');setInterval(()=>s.write('.'),20)}).listen(443,'0.0.0.0')
  const dns=require('dgram').createSocket('udp4')
  dns.on('message',(q,from)=>{
    const end=q.indexOf(0,12)+5, name=q.toString('latin1',12,end), isA=q[end-3]===1
    const ip=name.includes('ytimg')?[2,2,2,2]:[1,1,1,1]
    const head=Buffer.from([q[0],q[1],0x81,0x80,0,1,0,isA?1:0,0,0,0,0])
    dns.send(Buffer.concat([head,q.subarray(12,end),isA?Buffer.from([0xc0,12,0,1,0,1,0,0,0,0,0,4,...ip]):Buffer.alloc(0)]),from.port,from.address)
  }).bind(53,'0.0.0.0')`

// Prints "tcp 1.2.3.4:443" for every packet, and says so if it shows the address of the home network.
// Without that, an answer could never come back. Only TCP and UDP: the system itself sends other things.
const RECORDER = `
import socket, struct
s = socket.socket(socket.AF_PACKET, socket.SOCK_RAW, socket.htons(3)); s.bind(("home0", 0)); print("ready", flush=True)
while True:
    p = s.recv(65535); kind = p[12:14]
    if kind == b"\\x08\\x00": proto, src, dst, rest = p[23], socket.inet_ntoa(p[26:30]), socket.inet_ntoa(p[30:34]), p[14 + (p[14] & 15) * 4:]
    elif kind == b"\\x86\\xdd": proto, src, dst, rest = p[20], '', socket.inet_ntop(socket.AF_INET6, p[38:54]), p[54:]
    else: continue
    if proto in (6, 17): print("tcp" if proto == 6 else "udp", dst + ":" + str(struct.unpack("!H", rest[2:4])[0]) + (" with home address" if proto == 6 and src == "192.168.7.2" else ""), flush=True)
`

export interface PretendNetwork {
  /** Resets everything: the VPN is off, and the home network is the way out. */
  reset(): void
  vpnUp(): void
  /** The VPN keeps its address, but the way out is the home network again. */
  routeHome(): void
  routeViaVpn(): void
  /** The VPN loses its address, and the home network takes over. */
  vpnDrops(): void
  useDns(address: string): void
  /** What has been sent to the home network since the last call, each destination once. */
  atHome(): Promise<string[]>
  close(): void
}

export async function pretendNetwork(): Promise<PretendNetwork> {
  if (!sh('ip -o link').startsWith('1: lo') || sh('ip -o link').trim().split('\n').length !== 1)
    throw new Error('Run this with npm run test:vpn')
  const folder = mkdtempSync(join(tmpdir(), 'sourcetube-vpn-'))
  // Only this namespace sees these two files.
  const resolv = join(folder, 'resolv.conf')
  writeFileSync(resolv, '')
  writeFileSync(join(folder, 'nsswitch.conf'), 'hosts: files dns\n')
  sh(`mount --bind ${resolv} /etc/resolv.conf && mount --bind ${join(folder, 'nsswitch.conf')} /etc/nsswitch.conf`)

  sh('ip link set lo up')
  const peer: ChildProcess = spawn('unshare', ['-n', process.execPath, '-e', SERVER], { stdio: 'inherit' })
  await new Promise((resolve) => setTimeout(resolve, 500))
  sh(`ip link add vpn0 type veth peer name far netns ${peer.pid}`)
  sh('ip link add home0 type dummy && ip addr add 192.168.7.2/24 dev home0 && ip link set home0 up')
  sh(`nsenter -t ${peer.pid} -n sh -c 'ip addr add 10.9.0.1/24 dev far; ip addr add 1.1.1.1/32 dev far; ip addr add 2.2.2.2/32 dev far; ip link set far up'`)

  let seen: string[] = []
  const recorder = spawn('python3', ['-c', RECORDER], { stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise<void>((resolve) => recorder.stdout.setEncoding('utf8').on('data', (text: string) => {
    seen.push(...text.split('\n').filter((line) => line && line !== 'ready'))
    if (text.includes('ready')) resolve()
  }))

  const routeHome = (): void => void sh('ip route replace default dev home0')
  const routeViaVpn = (): void => void sh(`ip route replace default via ${VPN_DNS} dev vpn0`)
  const vpnDrops = (): void => void sh('ip addr flush dev vpn0; ip route replace default dev home0')
  return {
    reset: () => {
      sh('ip route flush 2.2.2.2')
      vpnDrops()
      seen = []
    },
    vpnUp: () => {
      sh(`ip addr replace ${VPN_ADDRESS}/24 dev vpn0; ip link set vpn0 up`)
      routeViaVpn()
    },
    routeHome, routeViaVpn, vpnDrops,
    useDns: (address) => writeFileSync(resolv, `nameserver ${address}\noptions timeout:1 attempts:1\n`),
    atHome: async () => {
      await new Promise((resolve) => setTimeout(resolve, 200)) // For the recorder to catch up.
      const found = [...new Set(seen)].sort()
      seen = []
      return found
    },
    close: () => {
      peer.kill()
      recorder.kill()
      rmSync(folder, { recursive: true, force: true })
    }
  }
}
