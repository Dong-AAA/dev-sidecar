/**
 * Host half of the Dev Sidecar proxy assistant.
 *
 * It reads and changes the current Windows user's WinINET proxy settings,
 * probes HTTPS connectivity to GitHub, and answers both the browser settings
 * page (through an authenticated same-origin route) and a read-only agent tool.
 */
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import net from 'node:net'
import tls from 'node:tls'

export const inject = ['webServer', 'tools']

const execFileAsync = promisify(execFile)
const API_PREFIX = '/api/dev-sidecar'
const TOOL_NAME = 'dev_sidecar_proxy'
const TEST_TIMEOUT_MS = 5000
const PS_REG_KEY = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
const MAX_BODY_BYTES = 16 * 1024

class RequestError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'RequestError'
    this.status = status
    this.code = code
  }
}

function powershellPath() {
  const root = process.env.SystemRoot || process.env.WINDIR
  return root ? `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe` : 'powershell.exe'
}

async function runPowerShell(script, env = {}, timeoutMs = 8000) {
  const encoded = Buffer.from(script, 'utf16le').toString('base64')
  const { stdout } = await execFileAsync(
    powershellPath(),
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
    {
      env: { ...process.env, ...env },
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
    },
  )
  return stdout.trim()
}

function normalizeHostPort(raw) {
  let value = String(raw ?? '').trim()
  if (value === '') return null
  value = value.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  if (/[\s/\\@]/.test(value)) return null
  if (value.startsWith('[')) {
    const match = /^\[([0-9a-f:.]+)\]:(\d{1,5})$/i.exec(value)
    if (!match || net.isIPv6(match[1]) === false) return null
    const port = Number(match[2])
    return port >= 1 && port <= 65535 ? `[${match[1]}]:${port}` : null
  }
  const match = /^([^:]+):(\d{1,5})$/.exec(value)
  if (!match) return null
  const host = match[1]
  const port = Number(match[2])
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null
  const hostname = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/
  if (net.isIPv4(host) === false && hostname.test(host) === false) return null
  return `${host}:${port}`
}

/**
 * Validate and normalize a Windows ProxyServer value.
 * Accepts `host:port`, an optional `http://` prefix, or a semicolon-separated
 * protocol list such as `http=127.0.0.1:7890;https=127.0.0.1:7890`.
 * @param raw user input or a registry value.
 * @returns the normalized value, or null when it is not a usable proxy address.
 */
export function normalizeProxyServer(raw) {
  if (typeof raw !== 'string') return null
  const value = raw.trim()
  if (value === '') return null
  if (!value.includes('=')) return normalizeHostPort(value)
  const parts = value.split(';').map(part => part.trim()).filter(Boolean)
  if (parts.length === 0) return null
  const normalized = []
  for (const part of parts) {
    const index = part.indexOf('=')
    if (index <= 0) return null
    const protocol = part.slice(0, index).trim().toLowerCase()
    if (!['http', 'https', 'socks', 'ftp'].includes(protocol)) return null
    const hostPort = normalizeHostPort(part.slice(index + 1))
    if (hostPort === null) return null
    normalized.push(`${protocol}=${hostPort}`)
  }
  return normalized.join(';')
}

function parseHostPort(normalized) {
  if (normalized.startsWith('[')) {
    const match = /^\[([^\]]+)\]:(\d+)$/.exec(normalized)
    return match ? { host: match[1], port: Number(match[2]) } : null
  }
  const index = normalized.lastIndexOf(':')
  if (index <= 0) return null
  return { host: normalized.slice(0, index), port: Number(normalized.slice(index + 1)) }
}

/** Pick the HTTP/HTTPS proxy used for an HTTPS target; null for unsupported schemes. */
export function pickHttpsProxy(server) {
  const value = typeof server === 'string' ? server.trim() : ''
  if (value === '') return null
  if (!value.includes('=')) {
    const normalized = normalizeHostPort(value)
    return normalized === null ? null : parseHostPort(normalized)
  }
  const entries = {}
  for (const part of value.split(';')) {
    const index = part.indexOf('=')
    if (index > 0) entries[part.slice(0, index).trim().toLowerCase()] = part.slice(index + 1).trim()
  }
  const chosen = entries.https || entries.http
  if (!chosen) return null
  const normalized = normalizeHostPort(chosen)
  return normalized === null ? null : parseHostPort(normalized)
}

/** Read the current Windows user's system proxy. Never writes. */
export async function readSystemProxy() {
  if (process.platform !== 'win32') return { supported: false, platform: process.platform }
  const script = [
    "$ErrorActionPreference='Stop'",
    `$key='${PS_REG_KEY}'`,
    '$p=Get-ItemProperty -Path $key',
    '$pe=0; $prop=$p.PSObject.Properties["ProxyEnable"]; if ($null -ne $prop -and $null -ne $prop.Value) { $pe=[int]$prop.Value }',
    '$server=""; $prop=$p.PSObject.Properties["ProxyServer"]; if ($null -ne $prop -and $null -ne $prop.Value) { $server=[string]$prop.Value }',
    '$override=""; $prop=$p.PSObject.Properties["ProxyOverride"]; if ($null -ne $prop -and $null -ne $prop.Value) { $override=[string]$prop.Value }',
    '$pac=""; $prop=$p.PSObject.Properties["AutoConfigURL"]; if ($null -ne $prop -and $null -ne $prop.Value) { $pac=[string]$prop.Value }',
    '$ad=0; $prop=$p.PSObject.Properties["AutoDetect"]; if ($null -ne $prop -and $null -ne $prop.Value) { $ad=[int]$prop.Value }',
    '[pscustomobject]@{ ProxyEnable=$pe; ProxyServer=$server; ProxyOverride=$override; AutoConfigURL=$pac; AutoDetect=$ad } | ConvertTo-Json -Compress',
  ].join('\n')
  const raw = JSON.parse(await runPowerShell(script))
  return {
    supported: true,
    platform: 'win32',
    enabled: Number(raw.ProxyEnable) === 1,
    server: String(raw.ProxyServer ?? ''),
    override: String(raw.ProxyOverride ?? ''),
    pacUrl: String(raw.AutoConfigURL ?? ''),
    autoDetect: Number(raw.AutoDetect) === 1,
  }
}

/**
 * Save the proxy address and toggle the current user's system proxy.
 * `server` omitted keeps the stored address; the existing bypass list is untouched.
 */
export async function setSystemProxy(input) {
  if (process.platform !== 'win32') {
    return { ok: false, error: { code: 'unsupported_platform', message: 'System proxy changes are supported only on Windows.' } }
  }
  const enabled = input?.enabled
  if (typeof enabled !== 'boolean') {
    return { ok: false, error: { code: 'invalid_request', message: 'enabled must be true or false.' } }
  }
  let normalized
  if (input?.server !== undefined && input?.server !== null && String(input.server).trim() !== '') {
    normalized = normalizeProxyServer(String(input.server))
    if (normalized === null) {
      return { ok: false, error: { code: 'invalid_server', message: 'Enter a proxy address such as 127.0.0.1:7890.' } }
    }
  }
  const before = await readSystemProxy()
  if (enabled && normalized === undefined && !before.server) {
    return { ok: false, error: { code: 'missing_server', message: 'A proxy address is required before enabling the system proxy.' } }
  }
  const script = [
    "$ErrorActionPreference='Stop'",
    `$key='${PS_REG_KEY}'`,
    'if ($env:DSH_DS_SERVER -ne "") { New-ItemProperty -Path $key -Name ProxyServer -Value $env:DSH_DS_SERVER -PropertyType String -Force | Out-Null }',
    'New-ItemProperty -Path $key -Name ProxyEnable -Value ([int]$env:DSH_DS_ENABLED) -PropertyType DWord -Force | Out-Null',
    "$signature='[DllImport(\"wininet.dll\", SetLastError=true)] public static extern bool InternetSetOption(IntPtr hInternet, int dwOption, IntPtr lpBuffer, int dwBufferLength); [DllImport(\"user32.dll\", SetLastError=true)] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);'",
    '$native=Add-Type -Namespace DshDevSidecar -Name Native -MemberDefinition $signature -PassThru -ErrorAction Stop | Select-Object -First 1',
    '$r1=$native::InternetSetOption([IntPtr]::Zero, 39, [IntPtr]::Zero, 0)',
    '$r2=$native::InternetSetOption([IntPtr]::Zero, 37, [IntPtr]::Zero, 0)',
    '$result=[UIntPtr]::Zero',
    '[void]$native::SendMessageTimeout([IntPtr]0xffff, 0x001A, [UIntPtr]::Zero, "WinInet\\Proxy", 2, 1000, [ref]$result)',
    '[pscustomobject]@{ notified = [bool]($r1 -and $r2) } | ConvertTo-Json -Compress',
  ].join('\n')
  const env = { DSH_DS_ENABLED: enabled ? '1' : '0', DSH_DS_SERVER: normalized ?? '' }
  let notified = false
  try {
    const output = await runPowerShell(script, env, 12000)
    notified = JSON.parse(output).notified === true
  } catch (error) {
    console.error('[dev-sidecar] failed to apply the system proxy:', error)
    // The registry write may already have happened; read it back so the user sees the real state.
    const afterFailure = await readSystemProxy().catch(() => null)
    return {
      ok: false,
      error: { code: 'apply_failed', message: 'Windows could not apply the proxy change.' },
      ...(afterFailure === null ? {} : { status: afterFailure }),
    }
  }
  const status = await readSystemProxy()
  return { ok: true, status, notified }
}

function classifyError(error) {
  const code = String(error?.code ?? '')
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EAI_FAIL') return 'dns'
  if (code === 'ECONNREFUSED') return 'refused'
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') return 'timeout'
  if (code === 'ECONNRESET') return 'reset'
  if (code.startsWith('ERR_TLS') || code.includes('CERT') || code === 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' || code === 'DEPTH_ZERO_SELF_SIGNED_CERT') return 'tls'
  return 'network'
}

function errorDetail(error) {
  return String(error?.code ?? error?.message ?? error ?? 'unknown error')
}

function formatHost(host) {
  return host.includes(':') ? `[${host}]` : host
}

/** Probe a direct TLS connection to host:443. */
export function probeDirect(host, { port = 443, timeoutMs = TEST_TIMEOUT_MS } = {}) {
  const started = Date.now()
  return new Promise((resolve) => {
    let settled = false
    let timer
    let socket
    const finish = (result) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (socket) socket.destroy()
      resolve({ ...result, ms: Math.max(0, Date.now() - started) })
    }
    try {
      socket = tls.connect({ host, port, servername: host })
    } catch (error) {
      finish({ ok: false, errorCode: classifyError(error), detail: errorDetail(error) })
      return
    }
    timer = setTimeout(() => finish({ ok: false, errorCode: 'timeout' }), timeoutMs)
    socket.once('secureConnect', () => finish({ ok: true }))
    socket.once('error', error => finish({ ok: false, errorCode: classifyError(error), detail: errorDetail(error) }))
  })
}

/** Probe host:443 through an HTTP CONNECT proxy, then complete TLS with GitHub. */
export function probeViaHttpProxy(host, proxy, { port = 443, timeoutMs = TEST_TIMEOUT_MS } = {}) {
  const started = Date.now()
  return new Promise((resolve) => {
    let settled = false
    let timer
    let tlsSocket
    let headerBuffer = Buffer.alloc(0)
    const socket = net.connect({ host: proxy.host, port: proxy.port })
    const finish = (result) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      if (tlsSocket) tlsSocket.destroy()
      socket.destroy()
      resolve({ ...result, ms: Math.max(0, Date.now() - started) })
    }
    const proxyFailure = (error) => {
      const kind = classifyError(error)
      finish({
        ok: false,
        errorCode: kind === 'timeout' ? 'timeout' : ['refused', 'network', 'reset'].includes(kind) ? 'proxy_unreachable' : kind,
        detail: errorDetail(error),
      })
    }
    const onData = (chunk) => {
      if (tlsSocket) return
      headerBuffer = Buffer.concat([headerBuffer, chunk])
      const end = headerBuffer.indexOf('\r\n\r\n')
      if (end === -1) {
        if (headerBuffer.length > 16384) finish({ ok: false, errorCode: 'proxy_bad_response' })
        return
      }
      const head = headerBuffer.subarray(0, end).toString('latin1')
      const match = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(head)
      const status = match ? Number(match[1]) : 0
      socket.removeListener('data', onData)
      if (status === 200) {
        tlsSocket = tls.connect({ socket, host, port, servername: host })
        tlsSocket.once('secureConnect', () => finish({ ok: true }))
        tlsSocket.once('error', error => finish({ ok: false, errorCode: classifyError(error), detail: errorDetail(error) }))
      } else if (status === 407) {
        finish({ ok: false, errorCode: 'proxy_auth', detail: 'HTTP 407' })
      } else {
        finish({ ok: false, errorCode: 'proxy_connect_failed', detail: `HTTP ${status || 'bad response'}` })
      }
    }
    timer = setTimeout(() => finish({ ok: false, errorCode: 'timeout' }), timeoutMs)
    socket.once('connect', () => {
      const authority = `${formatHost(host)}:${port}`
      socket.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\nProxy-Connection: keep-alive\r\n\r\n`)
    })
    socket.on('data', onData)
    socket.once('error', proxyFailure)
  })
}

/** Build machine-readable advice codes from the proxy state and probe results. */
export function buildAdvice({ proxy, githubDirect, apiDirect, githubProxy }) {
  const advice = []
  if (proxy.supported !== true) advice.push('unsupported_platform')
  const hasProxyResult = githubProxy !== null && githubProxy !== undefined
  const proxySkipped = hasProxyResult && githubProxy.skipped === true
  const proxyWorks = hasProxyResult && proxySkipped === false && githubProxy.ok === true
  if (githubDirect.ok) advice.push('direct_ok')
  else if (apiDirect.ok) advice.push('github_blocked_api_ok')
  else if (!proxyWorks) advice.push('network_unavailable')
  if (proxy.pacUrl || proxy.autoDetect) advice.push('automatic_proxy_configured')
  if (proxy.server) {
    if (proxyWorks) advice.push(proxy.enabled ? 'proxy_works' : 'proxy_ok_but_disabled')
    else if (proxySkipped || !hasProxyResult) advice.push('proxy_not_tested')
    else advice.push(proxy.enabled ? 'enabled_proxy_failing' : 'stored_proxy_failing')
  } else if (!githubDirect.ok && !proxyWorks) {
    advice.push('no_proxy_configured')
  }
  if (proxy.enabled && !proxy.server) advice.push('enabled_without_server')
  return advice
}

/** Test direct GitHub access and access through the saved system proxy. */
export async function testConnectivity({ timeoutMs = TEST_TIMEOUT_MS } = {}) {
  const proxy = await readSystemProxy()
  const proxyTarget = proxy.supported ? pickHttpsProxy(proxy.server) : null
  const proxySkipped = proxy.supported && proxy.server && proxyTarget === null
    ? { skipped: true, reason: 'unsupported_scheme' }
    : null
  const [githubDirect, apiDirect, githubProxy] = await Promise.all([
    probeDirect('github.com', { timeoutMs }),
    probeDirect('api.github.com', { timeoutMs }),
    proxyTarget === null ? Promise.resolve(null) : probeViaHttpProxy('github.com', proxyTarget, { timeoutMs }),
  ])
  const githubProxyResult = proxySkipped ?? githubProxy
  return {
    checkedAt: new Date().toISOString(),
    platform: process.platform,
    timeoutMs,
    proxy,
    tests: {
      github: { direct: githubDirect, proxy: githubProxyResult },
      api: { direct: apiDirect },
    },
    advice: buildAdvice({ proxy, githubDirect, apiDirect, githubProxy }),
  }
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw new RequestError(413, 'body_too_large', 'Request body is too large.')
    chunks.push(chunk)
  }
  if (size === 0) return {}
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object')
    }
    return parsed
  } catch {
    throw new RequestError(400, 'invalid_json', 'Request body must be a JSON object.')
  }
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  res.end(body)
}

/** Build the same-origin API handler used by the settings page. */
export function createApiHandler() {
  return async function handler(req, res) {
    try {
      // A custom header forces a CORS preflight for cross-site callers and keeps
      // the mutating endpoints reachable only from this plugin's own page.
      if (req.headers['x-dsh-dev-sidecar'] !== '1') {
        sendJson(res, 403, { ok: false, error: { code: 'forbidden', message: 'Missing required request header.' } })
        return
      }
      const url = new URL(req.url ?? '/', 'http://localhost')
      const path = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) || '/' : null
      if (req.method === 'GET' && (path === '/' || path === '/status')) {
        sendJson(res, 200, { ok: true, status: await readSystemProxy() })
        return
      }
      if (req.method === 'POST' && path === '/test') {
        sendJson(res, 200, { ok: true, ...(await testConnectivity()) })
        return
      }
      if (req.method === 'POST' && path === '/proxy') {
        const input = await readJsonBody(req)
        const result = await setSystemProxy(input)
        sendJson(res, result.ok ? 200 : 400, result)
        return
      }
      if (path === null) {
        sendJson(res, 404, { ok: false, error: { code: 'not_found', message: 'Unknown API path.' } })
        return
      }
      sendJson(res, 404, { ok: false, error: { code: 'not_found', message: 'Unknown API path.' } })
    } catch (error) {
      if (error instanceof RequestError) {
        sendJson(res, error.status, { ok: false, error: { code: error.code, message: error.message } })
        return
      }
      console.error('[dev-sidecar] API request failed:', error)
      sendJson(res, 500, { ok: false, error: { code: 'internal', message: 'The proxy assistant could not complete the request.' } })
    }
  }
}

/** Agent tool over the same operations as the settings page. */
export function createTool() {
  return {
    name: TOOL_NAME,
    description: 'Inspect or change the current Windows user\'s system proxy and test HTTPS connectivity to github.com and api.github.com directly and through the saved proxy. Use action "status" to read the proxy settings, action "test" for a connectivity report with troubleshooting advice codes, and action "set_proxy" to change the system proxy. Only call set_proxy when the user asks to change the system proxy or agrees to the proposed change; it affects this Windows user\'s network settings immediately.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['status', 'test', 'set_proxy'],
          description: 'status reads the Windows system proxy; test probes GitHub connectivity directly and through the saved proxy; set_proxy saves the address and enables or disables the system proxy.',
        },
        enabled: {
          type: 'boolean',
          description: 'For set_proxy: true enables the system proxy, false disables it.',
        },
        server: {
          type: 'string',
          description: 'For set_proxy: optional proxy address such as 127.0.0.1:7890. Omit to keep the saved address; when enabling, an address must already be saved or be supplied here.',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }],
    },
    async execute(args) {
      try {
        const action = args !== null && typeof args === 'object' ? args.action : undefined
        if (action === 'status') return JSON.stringify({ ok: true, status: await readSystemProxy() })
        if (action === 'test') return JSON.stringify({ ok: true, ...(await testConnectivity()) })
        if (action === 'set_proxy') {
          const input = { enabled: args.enabled }
          if (args.server !== undefined) input.server = args.server
          return JSON.stringify(await setSystemProxy(input))
        }
        throw new Error('dev_sidecar_proxy: action must be "status", "test", or "set_proxy".')
      } catch (error) {
        if (error instanceof Error && error.message.startsWith('dev_sidecar_proxy:')) throw error
        console.error('[dev-sidecar] tool operation failed:', error)
        return JSON.stringify({ ok: false, error: { code: 'host_error', message: 'The proxy assistant host operation failed.' } })
      }
    },
  }
}

/** Cordis Host entry point. */
export function apply(ctx) {
  const handler = createApiHandler()
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: API_PREFIX, handler }), 'dev-sidecar: API route')
  const tool = createTool()
  ctx.effect(() => ctx.tools.register(tool), 'dev-sidecar: read-only proxy tool')
}
