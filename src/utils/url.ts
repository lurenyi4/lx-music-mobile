/**
 * Pure-JS HTTP(S) URL parser safe on React Native 0.73 (where native `URL.prototype.*`
 * getters and `URLSearchParams.prototype.get` throw "not implemented").
 */

export interface ParsedHttpUrl {
  protocol: 'http:' | 'https:'
  hostname: string
  port: string
  hasUserinfo: boolean
  username: string
  password: string
  pathname: string
  search: string
  hash: string
  params: Record<string, string>
  getParam: (key: string) => string | null
}

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '))
  } catch {
    return value
  }
}

export const parseQueryParams = (search: string): Record<string, string> => {
  const params: Record<string, string> = {}
  const raw = search.startsWith('?') ? search.slice(1) : search
  if (!raw) return params
  for (const part of raw.split('&')) {
    if (!part) continue
    const eq = part.indexOf('=')
    const rawKey = eq >= 0 ? part.slice(0, eq) : part
    const rawVal = eq >= 0 ? part.slice(eq + 1) : ''
    const key = safeDecode(rawKey)
    if (!key) continue
    if (!Object.prototype.hasOwnProperty.call(params, key)) {
      params[key] = safeDecode(rawVal)
    }
  }
  return params
}

export const parseHttpUrl = (input: string): ParsedHttpUrl | null => {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()
  if (!trimmed) return null
  // Reject whitespace or ASCII control characters inside URL
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x20\x7F]/.test(trimmed)) return null

  const match = /^(https?):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(trimmed)
  if (!match) return null

  const protocol = `${match[1].toLowerCase()}:` as 'http:' | 'https:'
  const authority = match[2]
  const pathname = match[3] || '/'
  const search = match[4] ?? ''
  const hash = match[5] ?? ''

  if (!authority) return null

  let hostPort = authority
  let hasUserinfo = false
  let username = ''
  let password = ''
  const atIdx = authority.lastIndexOf('@')
  if (atIdx >= 0) {
    hasUserinfo = true
    const userinfo = authority.slice(0, atIdx)
    hostPort = authority.slice(atIdx + 1)
    const colonIdx = userinfo.indexOf(':')
    if (colonIdx >= 0) {
      username = userinfo.slice(0, colonIdx)
      password = userinfo.slice(colonIdx + 1)
    } else {
      username = userinfo
    }
  }

  let hostname = ''
  let port = ''
  if (hostPort.startsWith('[')) {
    const closeIdx = hostPort.indexOf(']')
    if (closeIdx < 0) return null
    hostname = hostPort.slice(0, closeIdx + 1).toLowerCase()
    const rest = hostPort.slice(closeIdx + 1)
    if (rest) {
      if (!rest.startsWith(':')) return null
      port = rest.slice(1)
    }
  } else {
    const colonIdx = hostPort.lastIndexOf(':')
    if (colonIdx >= 0) {
      hostname = hostPort.slice(0, colonIdx).toLowerCase()
      port = hostPort.slice(colonIdx + 1)
    } else {
      hostname = hostPort.toLowerCase()
    }
  }

  if (!hostname) return null
  if (port) {
    if (!/^\d{1,5}$/.test(port)) return null
    const portNum = Number(port)
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null
  }
  if (!hostname.startsWith('[') && !/^[a-z0-9.-]+$/i.test(hostname)) return null

  const params = parseQueryParams(search)
  return {
    protocol,
    hostname,
    port,
    hasUserinfo,
    username,
    password,
    pathname,
    search,
    hash,
    params,
    getParam: (key: string) => (Object.prototype.hasOwnProperty.call(params, key) ? params[key] : null),
  }
}
