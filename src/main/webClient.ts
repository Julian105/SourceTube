import type { Fetch } from './feeds'

// For what yt-dlp cannot do, or only slowly: reads YouTube's own pages the way its website does.

export type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

const FALLBACK_VERSION = '2.20261217.11.00'

/** The marker for where the next part of a list starts. */
export const isToken = (value: unknown): value is string => typeof value === 'string' && /^[\w%=-]{1,4000}$/.test(value)
export const changed = (what: string): Error => new Error(`The ${what} could not be read. YouTube may have changed its page.`)

export class WebClient {
  private version = FALLBACK_VERSION

  /** "what" is for messages, such as "posts". */
  constructor(private fetch: Fetch, private what: string, private missing = 'YouTube does not know this page. It may have been removed.') {}

  /** The data YouTube's page is built from. */
  async page(path: string): Promise<Json> {
    const html = await (await this.request(`https://www.youtube.com/${path}`, {})).text()
    this.version = /"INNERTUBE_CLIENT_VERSION":"([\d.]+)"/.exec(html)?.[1] ?? this.version
    return pageData(html, this.what)
  }

  /** The part that starts at this marker. "browse" belongs to channels, "next" to videos. */
  async part(kind: 'browse' | 'next', token: string): Promise<Json> {
    const body = { context: { client: { clientName: 'WEB', clientVersion: this.version, hl: 'en' } }, continuation: token }
    const response = await this.request(`https://www.youtube.com/youtubei/v1/${kind}?prettyPrint=false`, {
      method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }
    })
    return (await response.json()) as Json
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    let response: Response
    try {
      response = await this.fetch(url, { ...init, credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(30_000) })
    } catch {
      throw new Error('Could not reach YouTube. Check your connection.')
    }
    if (response.status === 404) throw new Error(this.missing)
    if (response.status === 429) throw new Error('YouTube is limiting requests from your connection. Try again later.')
    if (!response.ok) throw new Error(`YouTube did not send the ${this.what} (error ${response.status}).`)
    return response
  }
}

export function pageData(html: string, what: string): Json {
  const json = /var ytInitialData = (\{.*?\});<\/script>/s.exec(html)?.[1]
  if (!json) throw changed(what)
  return JSON.parse(json) as Json
}
