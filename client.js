/**
 * Browser half of the Dev Sidecar proxy assistant.
 * Registers one Settings section and its navigation icon, and talks to the
 * Host half through the authenticated same-origin route `/api/dev-sidecar`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-plugin-dev-sidecar',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useState } = React
    const NS = 'devSidecar'
    const API = '/api/dev-sidecar'

    const zh = {
      navTitle: '网络代理助手',
      title: 'Dev Sidecar 网络代理助手',
      subtitle: '查看并设置当前 Windows 用户的系统代理，检测 GitHub 连通性并获得排障建议。',
      proxyTitle: '系统代理',
      proxyHint: '修改的是当前 Windows 用户的手动系统代理（WinINET），会立即生效。停用只关闭手动代理开关，不清空已保存的地址。',
      status: '当前状态',
      enabled: '已启用',
      disabled: '未启用',
      manualProxy: '手动代理',
      pacLabel: '自动配置脚本 (PAC)',
      pacNone: '未配置',
      autoDetectLabel: '自动检测设置',
      on: '开启',
      off: '关闭',
      bypassLabel: '绕过列表',
      none: '无',
      extraProxyNote: '手动代理、PAC 和自动检测是独立设置；此处的开关只控制手动代理地址。',
      serverLabel: '代理地址',
      serverPlaceholder: '例如 127.0.0.1:7890',
      saveEnable: '保存并启用',
      disable: '停用系统代理',
      saving: '保存中…',
      loading: '读取中…',
      saved: '已保存代理地址并启用系统代理。',
      disabledDone: '系统代理已停用，已保存的地址仍然保留。',
      notifyWarning: '系统可能不会立即通知已打开的程序，必要时请重启浏览器。',
      loadFailed: '读取系统代理失败：',
      actionFailed: '操作失败：',
      unsupported: '此功能仅支持 Windows 系统代理；当前平台为',
      serverRequired: '请先填写代理地址，例如 127.0.0.1:7890。',
      serverInvalid: '代理地址格式无效，请填写主机:端口，例如 127.0.0.1:7890。',
      testTitle: 'GitHub 连通性检测',
      testHint: '检测 github.com 与 api.github.com 的 HTTPS 直连，以及通过已保存代理访问 github.com 的情况。每次检测每个目标最多等待约 5 秒。',
      testButton: '测试连接',
      testing: '检测中…',
      testDone: '检测完成，结果已更新。',
      notTested: '尚未检测。点击“测试连接”开始。',
      testFailed: '检测请求失败：',
      rowDirectGithub: 'github.com（直连）',
      rowDirectApi: 'api.github.com（直连）',
      rowProxyGithub: 'github.com（通过已保存的代理）',
      reachable: '可访问',
      failed: '失败',
      notTestedShort: '未检测',
      skipped: '已跳过',
      proxyNotConfigured: '未配置代理地址',
      unsupportedShort: '不支持',
      retry: '重试读取',
      adviceTitle: '建议',
      gitNote: '提示：系统代理主要影响浏览器等读取系统代理设置的程序，Git / pnpm 不一定读取它。如果 DSH 安装 GitHub 插件时仍然超时，请为 Git 单独配置代理，或使用能接管全局流量的网络工具。',
      error_timeout: '连接超时',
      error_dns: '域名解析失败',
      error_refused: '连接被拒绝',
      error_reset: '连接被重置',
      error_tls: 'TLS 握手失败',
      error_network: '网络错误',
      error_proxy_unreachable: '代理服务器不可达',
      error_proxy_connect_failed: '代理 CONNECT 失败',
      error_proxy_auth: '代理要求认证',
      error_proxy_bad_response: '代理响应异常',
      error_unsupported_scheme: '仅支持 HTTP/HTTPS 代理',
      error_apply_failed: 'Windows 无法应用代理更改。',
      error_forbidden: '请求被拒绝。',
      error_internal: '插件内部请求失败。',
      error_not_found: '接口不存在。',
      error_body_too_large: '请求内容过大。',
      error_invalid_request: '请求参数无效。',
      error_invalid_json: '请求格式无效。',
      error_host_error: '插件宿主操作失败。',
      advice_unsupported_platform: '当前插件只支持修改 Windows 系统代理。',
      advice_direct_ok: '直连 github.com 正常。',
      advice_github_blocked_api_ok: 'GitHub API 可以访问，但 github.com 直连失败，常见原因是 github.com 被当前网络干扰。建议启用可用代理或切换网络。',
      advice_network_unavailable: 'github.com 和 api.github.com 的直连都失败，且没有检测到可用代理；本机网络当前可能不可用。',
      advice_proxy_works: '已保存的代理可以连通 github.com，并且手动代理开关已启用。',
      advice_proxy_ok_but_disabled: '已保存的代理可以连通 github.com，但手动代理开关当前未启用。如果希望浏览器通过它访问网络，点击“保存并启用”。',
      advice_enabled_proxy_failing: '手动代理开关已启用，但通过它连不上 github.com。请检查代理软件是否正在运行、端口是否正确。',
      advice_stored_proxy_failing: '已保存的代理地址无法连通 github.com。如果代理软件还没启动，请先启动它；也可以换一个地址再试。',
      advice_no_proxy_configured: '直连失败且没有配置代理地址。如果本机已有代理软件，请启动它并把地址填到上方。',
      advice_enabled_without_server: '系统代理开关已启用，但没有填写代理地址。请填写地址或停用系统代理。',
      advice_proxy_not_tested: '已保存的代理不是 HTTP/HTTPS 代理，本插件没有测试它；以上只反映直连结果。',
      advice_automatic_proxy_configured: '检测到 PAC 自动配置脚本或自动检测设置；本插件的代理测试只使用已保存的手动代理地址，不使用 PAC 或自动检测。',
    }

    const en = {
      navTitle: 'Proxy assistant',
      title: 'Dev Sidecar proxy assistant',
      subtitle: 'Inspect and change the current Windows user\'s system proxy, test GitHub connectivity, and get troubleshooting advice.',
      proxyTitle: 'System proxy',
      proxyHint: 'Changes the current Windows user\'s manual system proxy (WinINET) and applies it immediately. Disabling only turns the manual proxy switch off and keeps the saved address.',
      status: 'Current status',
      enabled: 'Enabled',
      disabled: 'Not enabled',
      manualProxy: 'Manual proxy',
      pacLabel: 'Automatic config script (PAC)',
      pacNone: 'Not configured',
      autoDetectLabel: 'Auto-detect settings',
      on: 'On',
      off: 'Off',
      bypassLabel: 'Bypass list',
      none: 'None',
      extraProxyNote: 'Manual proxy, PAC, and auto-detection are separate settings; this switch controls only the manual proxy address.',
      serverLabel: 'Proxy address',
      serverPlaceholder: 'For example 127.0.0.1:7890',
      saveEnable: 'Save and enable',
      disable: 'Disable system proxy',
      saving: 'Saving…',
      loading: 'Loading…',
      saved: 'Saved the proxy address and enabled the system proxy.',
      disabledDone: 'System proxy disabled; the saved address is still available.',
      notifyWarning: 'Open programs may not pick up the change immediately; restart your browser if needed.',
      loadFailed: 'Could not read the system proxy: ',
      actionFailed: 'Operation failed: ',
      unsupported: 'This feature changes only the Windows system proxy; current platform: ',
      serverRequired: 'Enter a proxy address first, for example 127.0.0.1:7890.',
      serverInvalid: 'Invalid proxy address. Use host:port, for example 127.0.0.1:7890.',
      testTitle: 'GitHub connectivity',
      testHint: 'Checks direct HTTPS access to github.com and api.github.com, plus github.com through the saved proxy. Each target waits at most about 5 seconds per test.',
      testButton: 'Test connectivity',
      testing: 'Testing…',
      testDone: 'Test finished; results updated.',
      notTested: 'Not tested yet. Click "Test connectivity" to start.',
      testFailed: 'Test request failed: ',
      rowDirectGithub: 'github.com (direct)',
      rowDirectApi: 'api.github.com (direct)',
      rowProxyGithub: 'github.com (via saved proxy)',
      reachable: 'Reachable',
      failed: 'Failed',
      notTestedShort: 'Not tested',
      skipped: 'Skipped',
      proxyNotConfigured: 'No proxy address configured',
      unsupportedShort: 'Unsupported',
      retry: 'Retry',
      adviceTitle: 'Suggestions',
      gitNote: 'Note: the system proxy mainly affects browsers and other programs that read it; Git and pnpm do not necessarily use it. If DSH still times out installing GitHub plugins, configure a proxy for Git separately or use a network tool that captures traffic globally.',
      error_timeout: 'Connection timed out',
      error_dns: 'DNS lookup failed',
      error_refused: 'Connection refused',
      error_reset: 'Connection reset',
      error_tls: 'TLS handshake failed',
      error_network: 'Network error',
      error_proxy_unreachable: 'Proxy server unreachable',
      error_proxy_connect_failed: 'Proxy CONNECT failed',
      error_proxy_auth: 'Proxy authentication required',
      error_proxy_bad_response: 'Invalid proxy response',
      error_unsupported_scheme: 'Only HTTP/HTTPS proxies are tested',
      error_apply_failed: 'Windows could not apply the proxy change.',
      error_forbidden: 'The request was refused.',
      error_internal: 'The plugin could not complete the request.',
      error_not_found: 'The API endpoint was not found.',
      error_body_too_large: 'The request body is too large.',
      error_invalid_request: 'The request parameters are invalid.',
      error_invalid_json: 'The request body is not valid JSON.',
      error_host_error: 'The plugin host operation failed.',
      advice_unsupported_platform: 'This plugin can change the system proxy only on Windows.',
      advice_direct_ok: 'Direct access to github.com works.',
      advice_github_blocked_api_ok: 'The GitHub API is reachable but direct access to github.com fails, which often means github.com is being interfered with on this network. Enable a working proxy or switch networks.',
      advice_network_unavailable: 'Direct access to both github.com and api.github.com failed and no working proxy was detected; the local network may currently be unavailable.',
      advice_proxy_works: 'The saved proxy reaches github.com and the manual proxy switch is enabled.',
      advice_proxy_ok_but_disabled: 'The saved proxy reaches github.com, but the manual proxy switch is not enabled. Click "Save and enable" if you want the browser to use it.',
      advice_enabled_proxy_failing: 'The manual proxy switch is enabled but cannot reach github.com. Check that the proxy program is running and the port is correct.',
      advice_stored_proxy_failing: 'The saved proxy address cannot reach github.com. Start the proxy program if it is not running, or try another address.',
      advice_no_proxy_configured: 'Direct access failed and no proxy address is configured. If a local proxy program is available, start it and enter its address above.',
      advice_enabled_without_server: 'The system proxy is enabled without an address. Enter an address or disable the system proxy.',
      advice_proxy_not_tested: 'The saved proxy is not an HTTP/HTTPS proxy, so this plugin did not test it; the rows above show direct results only.',
      advice_automatic_proxy_configured: 'A PAC script or auto-detection is configured; this plugin\'s proxy test uses only the saved manual proxy address, not PAC or auto-detection.',
    }

    async function requestJson(path, options = {}) {
      const headers = { 'x-dsh-dev-sidecar': '1' }
      if (options.body !== undefined) headers['content-type'] = 'application/json'
      const response = await fetch(API + path, {
        method: options.method || 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: options.signal,
      })
      let data = null
      try {
        data = await response.json()
      } catch {
        // A non-JSON error page is reported below by its status code.
      }
      if (!response.ok) {
        const error = new Error(data?.error?.message || `HTTP ${response.status}`)
        error.code = data?.error?.code
        error.data = data
        throw error
      }
      return data
    }

    function describeError(error, t) {
      if (error?.code === 'invalid_server') return t('serverInvalid')
      if (error?.code === 'missing_server') return t('serverRequired')
      if (error?.code === 'unsupported_platform') return t('unsupported')
      if (error?.code) {
        const key = `error_${error.code}`
        const localized = t(key)
        if (localized !== key) return localized
      }
      return error?.message ? error.message : String(error)
    }

    function resultInfo(result, t) {
      if (!result) return { label: t('notTestedShort'), tone: 'idle', detail: '' }
      if (result.skipped) {
        return { label: t('skipped'), tone: 'idle', detail: t(`error_${result.reason || 'unsupported_scheme'}`) }
      }
      if (result.ok) return { label: t('reachable'), tone: 'success', detail: `${result.ms} ms` }
      const detail = t(`error_${result.errorCode || 'network'}`) + (result.detail ? ` (${result.detail})` : '') + (typeof result.ms === 'number' ? ` · ${result.ms} ms` : '')
      return { label: t('failed'), tone: 'error', detail }
    }

    function Badge({ tone, children }) {
      return h('span', { className: `dsh-ds-badge dsh-ds-badge-${tone}` }, children)
    }

    function ResultRow({ label, result, t }) {
      const info = resultInfo(result, t)
      return h('div', { className: 'dsh-ds-result' },
        h('span', { className: 'dsh-ds-result-label' }, label),
        h('span', { className: 'dsh-ds-result-right' },
          h(Badge, { tone: info.tone }, info.label),
          info.detail ? h('span', { className: 'dsh-ds-detail' }, info.detail) : null,
        ),
      )
    }

    function ProxyAssistant({ t }) {
      const [status, setStatus] = useState(null)
      const [input, setInput] = useState('')
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState('')
      const [notice, setNotice] = useState(null)
      const [report, setReport] = useState(null)
      const [reportError, setReportError] = useState(null)
      const [reloadKey, setReloadKey] = useState(0)
      const [announcement, setAnnouncement] = useState('')

      useEffect(() => {
        let active = true
        const controller = new AbortController()
        setLoading(true)
        setNotice(null)
        requestJson('/status', { signal: controller.signal }).then((data) => {
          if (!active) return
          setStatus(data.status)
          setInput(data.status.supported ? (data.status.server || '') : '')
        }).catch((error) => {
          if (!active || error?.name === 'AbortError') return
          setNotice({ kind: 'error', text: t('loadFailed') + describeError(error, t) })
        }).finally(() => {
          if (active) setLoading(false)
        })
        return () => {
          active = false
          controller.abort()
        }
      }, [reloadKey])

      const save = useCallback(async (enable) => {
        if (busy) return
        if (enable && input.trim() === '') {
          setNotice({ kind: 'error', text: t('serverRequired'), field: 'server' })
          return
        }
        setBusy(enable ? 'save' : 'disable')
        setNotice(null)
        try {
          const body = enable ? { enabled: true, server: input.trim() } : { enabled: false }
          const data = await requestJson('/proxy', { method: 'POST', body })
          if (!data.ok) {
            const error = new Error(data.error?.message || 'Request failed')
            error.code = data.error?.code
            throw error
          }
          setStatus(data.status)
          if (enable) setInput(data.status.supported ? (data.status.server || '') : '')
          setReport(null)
          setReportError(null)
          setAnnouncement('')
          const text = (enable ? t('saved') : t('disabledDone')) + (data.notified === false ? ' ' + t('notifyWarning') : '')
          setNotice({ kind: 'success', text })
        } catch (error) {
          const field = error?.code === 'invalid_server' || error?.code === 'missing_server' ? 'server' : undefined
          setNotice({ kind: 'error', text: t('actionFailed') + describeError(error, t), ...(field ? { field } : {}) })
          if (error?.data?.status) {
            setStatus(error.data.status)
          } else {
            try {
              const fresh = await requestJson('/status')
              setStatus(fresh.status)
            } catch {
              // Keep the last known status when the read-back also fails.
            }
          }
        } finally {
          setBusy('')
        }
      }, [busy, input, t])

      const test = useCallback(async () => {
        if (busy) return
        setBusy('test')
        setReportError(null)
        setAnnouncement('')
        try {
          const data = await requestJson('/test', { method: 'POST' })
          setReport(data)
          setAnnouncement(t('testDone'))
        } catch (error) {
          setReport(null)
          setReportError(t('testFailed') + describeError(error, t))
        } finally {
          setBusy('')
        }
      }, [busy, t])

      const changeInput = useCallback((event) => {
        setInput(event.target.value)
        if (report !== null || reportError !== null || announcement !== '') {
          setReport(null)
          setReportError(null)
          setAnnouncement('')
        }
        if (notice?.field === 'server') setNotice(null)
      }, [report, reportError, announcement, notice])

      const supported = status?.supported === true
      const disabled = loading || busy !== ''
      const proxyResult = report ? report.tests.github.proxy : null
      const hasProxy = Boolean(report?.proxy?.server)

      return h('div', { className: 'dsh-ds' },
        h('style', null, CSS),
        h('header', null,
          h('h2', { className: 'dsh-ds-title' }, t('title')),
          h('p', { className: 'dsh-ds-subtitle' }, t('subtitle')),
        ),
        h('section', { className: 'dsh-ds-card' },
          h('h3', { className: 'dsh-ds-card-title' }, t('proxyTitle')),
          loading
            ? h('p', { className: 'dsh-ds-hint', role: 'status' }, t('loading'))
            : !status
              ? h('div', { className: 'dsh-ds-actions' },
                  h('button', {
                    type: 'button', className: 'dsh-ds-btn',
                    onClick: () => setReloadKey(value => value + 1),
                  }, t('retry')),
                )
              : !supported
                ? h('p', { className: 'dsh-ds-notice dsh-ds-notice-warn' }, `${t('unsupported')} ${status.platform}`)
                : [
                    h('div', { className: 'dsh-ds-row', key: 'manual' },
                      h('span', { className: 'dsh-ds-label' }, t('manualProxy')),
                      h(Badge, { tone: status.enabled ? 'success' : 'idle' }, status.enabled ? t('enabled') : t('disabled')),
                    ),
                    h('div', { className: 'dsh-ds-row', key: 'pac' },
                      h('span', { className: 'dsh-ds-label' }, t('pacLabel')),
                      h('span', { className: 'dsh-ds-value' }, status.pacUrl || t('pacNone')),
                    ),
                    h('div', { className: 'dsh-ds-row', key: 'auto' },
                      h('span', { className: 'dsh-ds-label' }, t('autoDetectLabel')),
                      h('span', { className: 'dsh-ds-value' }, status.autoDetect ? t('on') : t('off')),
                    ),
                    h('div', { className: 'dsh-ds-row', key: 'bypass' },
                      h('span', { className: 'dsh-ds-label' }, t('bypassLabel')),
                      h('span', { className: 'dsh-ds-value' }, status.override || t('none')),
                    ),
                    status.pacUrl || status.autoDetect
                      ? h('p', { className: 'dsh-ds-hint', key: 'extra-note' }, t('extraProxyNote'))
                      : null,
                    h('form', {
                      key: 'form',
                      className: 'dsh-ds-form',
                      onSubmit: (event) => {
                        event.preventDefault()
                        void save(true)
                      },
                    },
                      h('div', { className: 'dsh-ds-field' },
                        h('label', { className: 'dsh-ds-label', htmlFor: 'dsh-ds-proxy-server' }, t('serverLabel')),
                        h('input', {
                          id: 'dsh-ds-proxy-server',
                          className: 'dsh-ds-input',
                          type: 'text',
                          value: input,
                          placeholder: t('serverPlaceholder'),
                          spellCheck: false,
                          autoComplete: 'off',
                          disabled,
                          'aria-invalid': notice?.field === 'server' ? 'true' : undefined,
                          'aria-describedby': notice?.field === 'server' ? 'dsh-ds-proxy-notice' : undefined,
                          onChange: changeInput,
                        }),
                      ),
                      h('div', { className: 'dsh-ds-actions' },
                        h('button', {
                          type: 'submit',
                          className: 'dsh-ds-btn dsh-ds-btn-primary',
                          disabled,
                        }, busy === 'save' ? t('saving') : t('saveEnable')),
                        h('button', {
                          type: 'button',
                          className: 'dsh-ds-btn',
                          disabled: disabled || !status.enabled,
                          onClick: () => void save(false),
                        }, t('disable')),
                      ),
                    ),
                  ],
          !loading && notice
            ? h('p', {
                id: notice.field === 'server' ? 'dsh-ds-proxy-notice' : undefined,
                className: `dsh-ds-notice dsh-ds-notice-${notice.kind}`,
                role: notice.kind === 'error' ? 'alert' : 'status',
                ...(notice.kind === 'error' ? {} : { 'aria-live': 'polite' }),
              }, notice.text)
            : null,
          h('p', { className: 'dsh-ds-hint' }, t('proxyHint')),
        ),
        h('section', { className: 'dsh-ds-card', 'aria-busy': busy === 'test' },
          h('h3', { className: 'dsh-ds-card-title' }, t('testTitle')),
          h('div', { className: 'dsh-ds-actions' },
            h('button', {
              type: 'button', className: 'dsh-ds-btn',
              disabled, onClick: () => void test(),
            }, busy === 'test' ? t('testing') : t('testButton')),
          ),
          h('p', { className: 'dsh-ds-sr', role: 'status', 'aria-live': 'polite' }, announcement),
          busy === 'test'
            ? h('div', { className: 'dsh-ds-progress', role: 'progressbar', 'aria-label': t('testing') },
                h('div', { className: 'dsh-ds-progress-bar' }),
              )
            : null,
          reportError
            ? h('p', { className: 'dsh-ds-notice dsh-ds-notice-error', role: 'alert' }, reportError)
            : !report
              ? h('p', { className: 'dsh-ds-hint' }, t('notTested'))
              : [
                  h('div', { className: 'dsh-ds-results', key: 'results' },
                    h(ResultRow, { label: t('rowDirectGithub'), result: report.tests.github.direct, t }),
                    h(ResultRow, { label: t('rowDirectApi'), result: report.tests.api.direct, t }),
                    report.proxy?.supported
                      ? (hasProxy
                          ? h(ResultRow, { label: t('rowProxyGithub'), result: proxyResult, t })
                          : h('div', { className: 'dsh-ds-result' },
                              h('span', { className: 'dsh-ds-result-label' }, t('rowProxyGithub')),
                              h(Badge, { tone: 'idle' }, t('proxyNotConfigured')),
                            ))
                      : null,
                  ),
                  report.advice?.length
                    ? h('div', { className: 'dsh-ds-advice', key: 'advice' },
                        h('div', { className: 'dsh-ds-subheading' }, t('adviceTitle')),
                        h('ul', { className: 'dsh-ds-advice-list' },
                          report.advice.map(code => h('li', { key: code, className: 'dsh-ds-advice-item' }, t(`advice_${code}`))),
                        ),
                      )
                    : null,
                ],
          h('p', { className: 'dsh-ds-hint' }, t('testHint')),
          h('p', { className: 'dsh-ds-hint' }, t('gitNote')),
        ),
      )
    }

    function NavIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      },
      h('circle', { cx: 12, cy: 12, r: 8.5 }),
      h('path', { d: 'M3.5 12h17' }),
      h('path', { d: 'M12 3.5c2.6 2.4 4 5.3 4 8.5s-1.4 6.1-4 8.5c-2.6-2.4-4-5.3-4-8.5s1.4-6.1 4-8.5Z' }),
      h('path', { d: 'M7.2 6.6c1.2.8 2.8 1.3 4.8 1.3s3.6-.5 4.8-1.3' }),
      h('path', { d: 'M7.2 17.4c1.2-.8 2.8-1.3 4.8-1.3s3.6.5 4.8 1.3' }),
      )
    }

    const CSS = `
.dsh-ds { display:flex; flex-direction:column; gap:24px; width:100%; min-width:0; padding:8px 0; color:var(--dsw-alias-label-primary); font-size:14px; line-height:22px; }
.dsh-ds-title { margin:0; font-size:18px; line-height:28px; font-weight:500; }
.dsh-ds-subtitle { margin:6px 0 0; color:var(--dsw-alias-label-secondary); font-size:13px; line-height:20px; }
.dsh-ds-card { display:flex; flex-direction:column; gap:14px; min-width:0; padding:16px; border:0.5px solid var(--dsw-alias-border-l2); border-radius:12px; background:var(--dsw-alias-bg-layer-2); }
.dsh-ds-card-title { margin:0; font-size:14px; line-height:22px; font-weight:600; }
.dsh-ds-row { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:8px 16px; min-width:0; }
.dsh-ds-label { color:var(--dsw-alias-label-secondary); font-size:13px; }
.dsh-ds-value { min-width:0; max-width:100%; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:19px; overflow-wrap:anywhere; }
.dsh-ds-form { display:flex; flex-direction:column; gap:14px; min-width:0; }
.dsh-ds-badge { display:inline-flex; align-items:center; padding:1px 8px; border-radius:999px; border:0.5px solid var(--dsw-alias-border-l2); font-size:12px; line-height:20px; white-space:nowrap; }
.dsh-ds-badge-success { color:var(--dsw-alias-state-success-primary); border-color:var(--dsw-alias-state-success-primary); }
.dsh-ds-badge-error { color:var(--dsw-alias-state-error-primary); border-color:var(--dsw-alias-state-error-primary); }
.dsh-ds-badge-warn { color:var(--dsw-alias-state-warn-primary); border-color:var(--dsw-alias-state-warn-primary); }
.dsh-ds-badge-idle { color:var(--dsw-alias-label-secondary); }
.dsh-ds-field { display:flex; flex-direction:column; gap:6px; min-width:0; }
.dsh-ds-input { width:100%; box-sizing:border-box; padding:8px 10px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font:inherit; outline:none; }
.dsh-ds-input::placeholder { color:var(--dsw-alias-label-secondary); opacity:0.8; }
.dsh-ds-input:focus-visible { border-color:var(--dsw-alias-brand-primary); box-shadow:0 0 0 1px var(--dsw-alias-brand-primary); }
.dsh-ds-input:disabled { opacity:0.6; }
.dsh-ds-actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
.dsh-ds-btn { appearance:none; display:inline-flex; align-items:center; justify-content:center; padding:7px 14px; border-radius:8px; border:1px solid var(--dsw-alias-border-l2); background:transparent; color:var(--dsw-alias-label-primary); font:inherit; font-size:13px; line-height:20px; cursor:pointer; white-space:nowrap; }
.dsh-ds-btn:hover:not(:disabled) { background:var(--dsw-alias-bg-base); }
.dsh-ds-btn:focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
.dsh-ds-btn:disabled { opacity:0.55; cursor:default; }
.dsh-ds-btn-primary { background:var(--dsw-alias-label-primary); border-color:var(--dsw-alias-label-primary); color:var(--dsw-alias-bg-base); }
.dsh-ds-btn-primary:hover:not(:disabled) { background:var(--dsw-alias-label-primary); opacity:0.9; }
.dsh-ds-notice { margin:0; font-size:13px; line-height:20px; overflow-wrap:anywhere; }
.dsh-ds-notice-success { color:var(--dsw-alias-state-success-primary); }
.dsh-ds-notice-error { color:var(--dsw-alias-state-error-primary); }
.dsh-ds-notice-info { color:var(--dsw-alias-label-secondary); }
.dsh-ds-notice-warn { color:var(--dsw-alias-state-warn-primary); }
.dsh-ds-hint { margin:0; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:19px; }
.dsh-ds-results { display:flex; flex-direction:column; }
.dsh-ds-result { display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:6px 16px; padding:9px 0; border-top:0.5px solid var(--dsw-alias-border-l1); }
.dsh-ds-result:first-child { border-top:none; }
.dsh-ds-result-label { font-size:13px; }
.dsh-ds-result-right { display:flex; flex-wrap:wrap; align-items:center; gap:8px; min-width:0; }
.dsh-ds-detail { color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; overflow-wrap:anywhere; }
.dsh-ds-subheading { margin:2px 0 0; font-size:13px; font-weight:600; }
.dsh-ds-advice { display:flex; flex-direction:column; gap:6px; }
.dsh-ds-advice-list { margin:0; padding-left:18px; display:flex; flex-direction:column; gap:4px; }
.dsh-ds-advice-item { font-size:13px; line-height:20px; color:var(--dsw-alias-label-primary); }
.dsh-ds-progress { position:relative; height:3px; border-radius:999px; overflow:hidden; background:var(--dsw-alias-bg-base); }
.dsh-ds-progress-bar { position:absolute; top:0; bottom:0; width:35%; border-radius:999px; background:var(--dsw-alias-brand-primary); animation:dsh-ds-slide 1.1s ease-in-out infinite; }
.dsh-ds-sr { position:absolute; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap; border:0; }
@keyframes dsh-ds-slide { 0% { left:-35%; } 100% { left:100%; } }
@media (prefers-reduced-motion: reduce) { .dsh-ds-progress-bar { animation:none; left:0; width:100%; opacity:0.6; } }
`

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dev-sidecar: dictionaries')
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'dev-sidecar',
          order: 60,
          label: () => t('navTitle'),
          locale: NS,
        }, ProxyAssistant)), 'dev-sidecar: settings section')
        ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'dev-sidecar',
          order: 60,
        }, NavIcon)), 'dev-sidecar: settings icon')
      },
    }
  },
})
