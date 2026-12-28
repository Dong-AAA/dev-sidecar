import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import {
  buildAdvice,
  createApiHandler,
  createTool,
  normalizeProxyServer,
  pickHttpsProxy,
} from '../index.js'

test('normalizeProxyServer accepts common proxy address forms', () => {
  assert.equal(normalizeProxyServer('127.0.0.1:7890'), '127.0.0.1:7890')
  assert.equal(normalizeProxyServer('localhost:7890'), 'localhost:7890')
  assert.equal(normalizeProxyServer('http://127.0.0.1:7890/'), '127.0.0.1:7890')
  assert.equal(normalizeProxyServer('http=127.0.0.1:7890;https=127.0.0.1:7891'), 'http=127.0.0.1:7890;https=127.0.0.1:7891')
  assert.equal(normalizeProxyServer('[::1]:7890'), '[::1]:7890')
})

test('normalizeProxyServer rejects unusable addresses', () => {
  assert.equal(normalizeProxyServer(''), null)
  assert.equal(normalizeProxyServer('127.0.0.1'), null)
  assert.equal(normalizeProxyServer('127.0.0.1:0'), null)
  assert.equal(normalizeProxyServer('127.0.0.1:70000'), null)
  assert.equal(normalizeProxyServer('http://user:pass@127.0.0.1:7890'), null)
  assert.equal(normalizeProxyServer('127.0.0.1:7890/path'), null)
  assert.equal(normalizeProxyServer('bad host:7890'), null)
  assert.equal(normalizeProxyServer('ftp=127.0.0.1:7890;http=127.0.0.1:7891'), 'ftp=127.0.0.1:7890;http=127.0.0.1:7891')
  assert.equal(normalizeProxyServer('unknown=127.0.0.1:7890'), null)
})

test('pickHttpsProxy chooses the HTTPS entry, then HTTP, and skips SOCKS-only', () => {
  assert.deepEqual(pickHttpsProxy('127.0.0.1:7890'), { host: '127.0.0.1', port: 7890 })
  assert.deepEqual(pickHttpsProxy('http=127.0.0.1:7890;https=127.0.0.1:7891'), { host: '127.0.0.1', port: 7891 })
  assert.deepEqual(pickHttpsProxy('http=127.0.0.1:7890;socks=127.0.0.1:7891'), { host: '127.0.0.1', port: 7890 })
  assert.equal(pickHttpsProxy('socks=127.0.0.1:7890'), null)
  assert.equal(pickHttpsProxy(''), null)
})

const ok = { ok: true, ms: 10 }
const fail = { ok: false, ms: 5001, errorCode: 'timeout' }

test('buildAdvice reports a healthy direct connection', () => {
  const advice = buildAdvice({
    proxy: { supported: true, enabled: false, server: '' },
    githubDirect: ok, apiDirect: ok, githubProxy: null,
  })
  assert.deepEqual(advice, ['direct_ok'])
})

test('buildAdvice detects a blocked github.com with a reachable API', () => {
  const advice = buildAdvice({
    proxy: { supported: true, enabled: false, server: '' },
    githubDirect: fail, apiDirect: ok, githubProxy: null,
  })
  assert.deepEqual(advice, ['github_blocked_api_ok', 'no_proxy_configured'])
})

test('buildAdvice suggests enabling a working saved proxy', () => {
  const advice = buildAdvice({
    proxy: { supported: true, enabled: false, server: '127.0.0.1:7890' },
    githubDirect: fail, apiDirect: ok, githubProxy: ok,
  })
  assert.deepEqual(advice, ['github_blocked_api_ok', 'proxy_ok_but_disabled'])
})

test('buildAdvice reports an enabled proxy that cannot reach GitHub', () => {
  const advice = buildAdvice({
    proxy: { supported: true, enabled: true, server: '127.0.0.1:7890' },
    githubDirect: fail, apiDirect: ok, githubProxy: fail,
  })
  assert.deepEqual(advice, ['github_blocked_api_ok', 'enabled_proxy_failing'])
})

test('buildAdvice reports a full network failure and a missing server', () => {
  const advice = buildAdvice({
    proxy: { supported: true, enabled: true, server: '' },
    githubDirect: fail, apiDirect: fail, githubProxy: null,
  })
  assert.deepEqual(advice, ['network_unavailable', 'no_proxy_configured', 'enabled_without_server'])
})

test('buildAdvice does not call a skipped SOCKS proxy failing', () => {
  const advice = buildAdvice({
    proxy: { supported: true, enabled: false, server: 'socks=127.0.0.1:7890' },
    githubDirect: fail, apiDirect: ok, githubProxy: { skipped: true, reason: 'unsupported_scheme' },
  })
  assert.deepEqual(advice, ['github_blocked_api_ok', 'proxy_not_tested'])
})

test('buildAdvice keeps direct success separate from an enabled failing proxy', () => {
  const advice = buildAdvice({
    proxy: { supported: true, enabled: true, server: '127.0.0.1:7890' },
    githubDirect: ok, apiDirect: ok, githubProxy: fail,
  })
  assert.deepEqual(advice, ['direct_ok', 'enabled_proxy_failing'])
})

test('buildAdvice reports a working proxy without claiming the network is down', () => {
  const disabled = buildAdvice({
    proxy: { supported: true, enabled: false, server: '127.0.0.1:7890' },
    githubDirect: fail, apiDirect: fail, githubProxy: ok,
  })
  assert.deepEqual(disabled, ['proxy_ok_but_disabled'])
  const enabled = buildAdvice({
    proxy: { supported: true, enabled: true, server: '127.0.0.1:7890' },
    githubDirect: fail, apiDirect: fail, githubProxy: ok,
  })
  assert.deepEqual(enabled, ['proxy_works'])
})

test('buildAdvice mentions PAC or auto-detection separately from the manual proxy', () => {
  const advice = buildAdvice({
    proxy: { supported: true, enabled: false, server: '', pacUrl: 'http://127.0.0.1:8080/pac', autoDetect: true },
    githubDirect: ok, apiDirect: ok, githubProxy: null,
  })
  assert.deepEqual(advice, ['direct_ok', 'automatic_proxy_configured'])
})

function listen(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler)
    server.listen(0, '127.0.0.1', () => resolve({
      server,
      url: `http://127.0.0.1:${server.address().port}`,
    }))
  })
}

test('API handler requires its custom header and validates requests', async () => {
  const { server, url } = await listen(createApiHandler())
  try {
    const forbidden = await fetch(`${url}/api/dev-sidecar/status`)
    assert.equal(forbidden.status, 403)
    assert.equal((await forbidden.json()).error.code, 'forbidden')

    const unknown = await fetch(`${url}/api/dev-sidecar/nope`, { headers: { 'x-dsh-dev-sidecar': '1' } })
    assert.equal(unknown.status, 404)

    const badJson = await fetch(`${url}/api/dev-sidecar/proxy`, {
      method: 'POST',
      headers: { 'x-dsh-dev-sidecar': '1', 'content-type': 'application/json' },
      body: '{',
    })
    assert.equal(badJson.status, 400)
    assert.equal((await badJson.json()).error.code, 'invalid_json')

    const badEnabled = await fetch(`${url}/api/dev-sidecar/proxy`, {
      method: 'POST',
      headers: { 'x-dsh-dev-sidecar': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ enabled: 'yes' }),
    })
    assert.equal(badEnabled.status, 400)
    assert.equal((await badEnabled.json()).error.code, 'invalid_request')
  } finally {
    server.close()
  }
})

test('agent tool exposes the shared operations and rejects unknown actions', async () => {
  const tool = createTool()
  assert.equal(tool.name, 'dev_sidecar_proxy')
  assert.deepEqual(tool.parameters.properties.action.enum, ['status', 'test', 'set_proxy'])
  await assert.rejects(() => tool.execute({ action: 'unknown' }), /status.*test.*set_proxy/)
  assert.equal(tool.output.render({}, 'hello')[0].text, 'hello')
})
