import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react';
import { useOpenAIOAuthHtmlStudioActions } from '../actions/useOpenAIOAuthHtmlStudioActions';
import { useOpenAIOAuthHtmlStudioViewModel } from '../hooks/useOpenAIOAuthHtmlStudioViewModel';
import './openai-oauth-html-studio.css';

const AUTH_STATUS_BADGE: Record<
  string,
  { readonly label: string; readonly className: string }
> = {
  disconnected: {
    label: 'READY',
    className: 'bg-slate-800 text-slate-200',
  },
  checking: {
    label: 'CONNECTING',
    className: 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40',
  },
  authorizing: {
    label: 'PKCE READY',
    className: 'bg-amber-500/20 text-amber-200 border border-amber-400/45',
  },
  connected: {
    label: 'OAUTH CONNECTED',
    className:
      'bg-emerald-500/20 text-emerald-200 border border-emerald-400/45',
  },
  error: {
    label: 'AUTH ERROR',
    className: 'bg-rose-500/20 text-rose-200 border border-rose-400/45',
  },
};

export function OpenAIOAuthHtmlStudioView() {
  const actions = useOpenAIOAuthHtmlStudioActions();
  const vm = useOpenAIOAuthHtmlStudioViewModel();

  const gutterRef = useRef<HTMLDivElement | null>(null);
  const [promptInput, setPromptInput] = useState('');
  const [bearerInput, setBearerInput] = useState('');
  const [copiedHtml, setCopiedHtml] = useState(false);

  const authBadge =
    AUTH_STATUS_BADGE[vm.auth.status] ?? AUTH_STATUS_BADGE.disconnected!;

  const handlePromptSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!promptInput.trim() || vm.doc.streaming) return;
    actions.generateLiveHtml(promptInput.trim());
  };

  const handleEditorKeyDown = (ev: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      actions.saveManualHtml(vm.displayedHtml);
      return;
    }
    if (ev.key === 'Tab') {
      ev.preventDefault();
      const target = ev.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${vm.displayedHtml.slice(0, start)}  ${vm.displayedHtml.slice(end)}`;
      actions.setManualHtmlDraft(next);
      globalThis.requestAnimationFrame(() => {
        target.selectionStart = target.selectionEnd = start + 2;
      });
    }
  };

  const handleCopyHtml = async () => {
    try {
      await globalThis.navigator?.clipboard?.writeText(vm.displayedHtml);
      setCopiedHtml(true);
      globalThis.setTimeout(() => setCopiedHtml(false), 1600);
    } catch {
      // Ignore clipboard failures in restricted frames
    }
  };

  const previewWidthClass =
    vm.ui.previewViewport === 'mobile'
      ? 'max-w-[390px] mx-auto border-x border-slate-800'
      : vm.ui.previewViewport === 'tablet'
        ? 'max-w-[768px] mx-auto border-x border-slate-800'
        : 'w-full';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-4 pb-20 md:px-6">
      <div className="max-w-[1440px] mx-auto space-y-4">
        {/* ZONE 1: Compact OAuth Mode, Prompt Bar & Collapsible OAuth Config */}
        <header className="rounded-xl border border-slate-800 bg-slate-900/95 overflow-hidden shadow-md">
          <div className="px-4 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h1 className="text-lg md:text-xl font-bold tracking-tight text-white">
                  OpenAI OAuth × WebMCP HTML Studio
                </h1>
                <span
                  data-testid="oauth-status-badge"
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${authBadge.className}`}
                >
                  {vm.auth.mode === 'offline-demo' &&
                  vm.auth.status === 'disconnected'
                    ? 'OFFLINE DEMO'
                    : authBadge.label}
                </span>
                <span
                  data-testid="webmcp-scope-badge"
                  className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold ${
                    vm.webmcp.scopeMounted
                      ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/35'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  WebMCP {vm.webmcp.registeredTools.length} tools
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  data-testid="toggle-oauth-drawer-btn"
                  onClick={() =>
                    actions.setShowAuthDrawer(!vm.ui.showAuthDrawer)
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    vm.ui.showAuthDrawer
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                  }`}
                >
                  🔐 OAuth/프록시 설정 {vm.ui.showAuthDrawer ? '▲' : '▾'}
                </button>

                <button
                  type="button"
                  onClick={actions.resetStudio}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
                >
                  초기화
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
              <div
                data-testid="oauth-mode-switch"
                className="inline-flex flex-wrap rounded-lg border border-slate-800 bg-slate-950 p-0.5"
              >
                {vm.connectionModeOptions.map((opt) => {
                  const active = vm.auth.mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => actions.setConnectionMode(opt.id)}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                        active
                          ? 'bg-cyan-500 text-slate-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <span className="text-[11px] text-slate-400 truncate max-w-[460px]">
                {vm.auth.statusMessage}
              </span>
            </div>

            {/* Prompt Composer Row */}
            <form
              onSubmit={handlePromptSubmit}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2 border-t border-slate-800/80"
            >
              <input
                type="text"
                data-testid="html-prompt-input"
                value={promptInput}
                onChange={(ev) => setPromptInput(ev.target.value)}
                disabled={vm.doc.streaming}
                placeholder="실시간으로 생성·수정할 HTML UI를 설명하세요 (예: WebMCP 버튼과 가격표가 있는 SaaS 랜딩 페이지)"
                className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
              <select
                aria-label="모델 선택"
                value={vm.auth.model}
                onChange={(ev) => actions.setSelectedModel(ev.target.value)}
                disabled={vm.doc.streaming}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
              >
                {vm.modelOptions.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              {vm.doc.streaming ? (
                <button
                  type="button"
                  onClick={actions.stopGeneration}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white shrink-0 transition-colors"
                >
                  생성 중지
                </button>
              ) : (
                <button
                  type="submit"
                  data-testid="generate-html-btn"
                  disabled={!promptInput.trim()}
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 shrink-0 transition-colors"
                >
                  실시간 HTML 생성
                </button>
              )}
            </form>

            {/* Starter Prompt Chips */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-slate-400">추천 프롬프트:</span>
              {vm.promptPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setPromptInput(preset.prompt)}
                  className="px-2 py-0.5 rounded border border-slate-800 bg-slate-950 text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200 transition-colors"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Collapsible OAuth / Local Proxy Config Drawer */}
            {vm.ui.showAuthDrawer ? (
              <div
                data-testid="oauth-config-drawer"
                className="rounded-lg border border-slate-800 bg-slate-950/90 p-3.5 space-y-3 text-xs"
              >
                {vm.auth.mode === 'openai-oauth-proxy' ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-cyan-300">
                        EvanZhouDev/openai-oauth 로컬 프록시 연결
                      </span>
                      <code className="px-2 py-0.5 rounded bg-slate-900 text-emerald-300 font-mono text-[11px]">
                        npx openai-oauth@latest
                      </code>
                    </div>
                    <p className="text-slate-300 leading-relaxed">
                      ChatGPT 계정 OAuth 세션으로{' '}
                      <code className="font-mono text-slate-100">
                        http://127.0.0.1:10531/v1
                      </code>
                      (개발 서버 프록시{' '}
                      <code className="font-mono text-slate-100">
                        /openai-oauth-api/v1
                      </code>
                      )에 연결합니다. API 키 없이 바로 스트리밍이 가능합니다.
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        data-testid="proxy-url-input"
                        value={vm.auth.proxyBaseUrl}
                        onChange={(ev) =>
                          actions.setProxyBaseUrl(ev.target.value)
                        }
                        className="flex-1 min-w-[220px] rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                      />
                      <button
                        type="button"
                        data-testid="probe-proxy-btn"
                        onClick={actions.probeOAuthProxy}
                        className="px-3 py-1.5 rounded-md font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors"
                      >
                        프록시 연결 확인
                      </button>
                    </div>
                  </div>
                ) : vm.auth.mode === 'siwc-pkce' ? (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-amber-300">
                        Sign in with ChatGPT (OIDC + OAuth 2.0 PKCE S256)
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        {vm.siwcEndpoints.authorizationEndpoint}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <label className="space-y-1">
                        <span className="block text-[11px] text-slate-400">
                          Client ID (oaiapp_...)
                        </span>
                        <input
                          type="text"
                          data-testid="siwc-client-id-input"
                          value={vm.auth.siwcConfig.clientId}
                          onChange={(ev) =>
                            actions.updateSiwcConfig({
                              clientId: ev.target.value,
                            })
                          }
                          className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[11px] text-slate-400">
                          Redirect URI
                        </span>
                        <input
                          type="text"
                          value={vm.auth.siwcConfig.redirectUri}
                          onChange={(ev) =>
                            actions.updateSiwcConfig({
                              redirectUri: ev.target.value,
                            })
                          }
                          className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[11px] text-slate-400">
                          Scopes (Identity + Plan Inference)
                        </span>
                        <input
                          type="text"
                          value={vm.auth.siwcConfig.scopes}
                          onChange={(ev) =>
                            actions.updateSiwcConfig({
                              scopes: ev.target.value,
                            })
                          }
                          className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="block text-[11px] text-slate-400">
                          Optional Bearer Access Token (Responses API 테스트)
                        </span>
                        <div className="flex gap-1.5">
                          <input
                            type="password"
                            value={bearerInput}
                            onChange={(ev) => setBearerInput(ev.target.value)}
                            placeholder="eyJ... (세션 토큰)"
                            className="flex-1 min-w-0 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              actions.setManualBearerToken(bearerInput);
                              setBearerInput('');
                            }}
                            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 shrink-0"
                          >
                            적용
                          </button>
                        </div>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        data-testid="siwc-login-btn"
                        onClick={actions.startSiwcPkceLogin}
                        className="px-3.5 py-1.5 rounded-md font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 transition-colors"
                      >
                        PKCE (S256) 인증 URL 생성
                      </button>
                      {vm.auth.lastAuthorizeUrl ? (
                        <a
                          href={vm.auth.lastAuthorizeUrl}
                          target="_blank"
                          rel="noreferrer"
                          data-testid="siwc-authorize-link"
                          className="px-3 py-1.5 rounded-md font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 transition-colors"
                        >
                          auth.openai.com 로그인 열기 ↗
                        </a>
                      ) : null}
                      {vm.auth.status === 'connected' ? (
                        <button
                          type="button"
                          onClick={actions.disconnectOAuth}
                          className="px-2.5 py-1.5 rounded-md bg-rose-950/70 hover:bg-rose-900 border border-rose-700/60 text-rose-200"
                        >
                          세션 연결 해제
                        </button>
                      ) : null}
                    </div>

                    {/* Central Auth Test SIWC BFF Bridge */}
                    <div
                      data-testid="central-auth-bff-box"
                      className="rounded-lg border border-cyan-500/35 bg-cyan-950/20 p-3 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-cyan-200">
                          🛡️ Central Auth SIWC BFF 연동 (
                          <code className="font-mono">
                            central-auth-test :4003
                          </code>
                          )
                        </span>
                        <span className="text-[11px] text-slate-300">
                          HttpOnly 세션 · jose JWKS 서명 검증 · 일일 쿼터 게이트
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          aria-label="Central Auth BFF URL"
                          value={vm.auth.siwcConfig.bffBaseUrl}
                          onChange={(ev) =>
                            actions.updateSiwcConfig({
                              bffBaseUrl: ev.target.value,
                            })
                          }
                          className="w-44 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 font-mono text-xs text-slate-100"
                        />
                        <button
                          type="button"
                          data-testid="check-bff-session-btn"
                          onClick={actions.checkCentralAuthBffSession}
                          className="px-2.5 py-1 rounded-md font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 transition-colors"
                        >
                          BFF 세션 확인
                        </button>
                        <button
                          type="button"
                          data-testid="bff-authorize-btn"
                          onClick={actions.startCentralAuthBffLogin}
                          className="px-2.5 py-1 rounded-md font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors"
                        >
                          BFF PKCE 로그인 URL 발급
                        </button>
                        {vm.auth.bffSession?.authenticated ? (
                          <button
                            type="button"
                            onClick={actions.logoutCentralAuthBffSession}
                            className="px-2.5 py-1 rounded-md bg-rose-950/70 hover:bg-rose-900 border border-rose-700/60 text-rose-200"
                          >
                            BFF 로그아웃
                          </button>
                        ) : null}
                      </div>
                      {vm.auth.bffSession ? (
                        <div
                          data-testid="bff-session-summary"
                          className="font-mono text-[11px] text-emerald-200 flex flex-wrap items-center gap-3"
                        >
                          <span>
                            authenticated:{' '}
                            <strong>
                              {String(vm.auth.bffSession.authenticated)}
                            </strong>
                          </span>
                          {vm.auth.bffSession.userKey ? (
                            <span>userKey: {vm.auth.bffSession.userKey}</span>
                          ) : null}
                          {vm.auth.bffSession.email ? (
                            <span>email: {vm.auth.bffSession.email}</span>
                          ) : null}
                          {vm.auth.bffSession.quota ? (
                            <span>
                              quota: {vm.auth.bffSession.quota.used}/
                              {vm.auth.bffSession.quota.limit} (남음{' '}
                              {vm.auth.bffSession.quota.remaining})
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className="text-slate-300 leading-relaxed">
                    현재{' '}
                    <strong className="text-cyan-300">
                      오프라인 라이브 데모
                    </strong>
                    가 활성화되어 있습니다. 별도 서버 없이 상단 프롬프트로
                    실시간 HTML 스트리밍과 내장 WebMCP 도구 실행을 바로 테스트할
                    수 있습니다.
                  </p>
                )}

                {vm.auth.error ? (
                  <div
                    data-testid="oauth-error-banner"
                    className="rounded border border-rose-500/45 bg-rose-950/45 px-3 py-1.5 text-rose-200"
                  >
                    {vm.auth.error}
                  </div>
                ) : null}
              </div>
            ) : null}

            {vm.doc.generationError ? (
              <div className="rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-200">
                {vm.doc.generationError}
              </div>
            ) : null}

            {vm.doc.lastSummary ? (
              <div
                data-testid="studio-last-summary"
                className="rounded-lg border border-emerald-500/35 bg-emerald-950/25 px-3 py-1.5 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2"
              >
                <span>✓ {vm.doc.lastSummary}</span>
                <span className="font-mono text-[11px] text-emerald-300">
                  rev.{vm.doc.revision}
                </span>
              </div>
            ) : null}
          </div>
        </header>

        {/* ZONE 2: Live Code Editor (5/12) + Live HTML5 Preview with WebMCP Bridge (7/12) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT: Code Viewer / Direct Editor / Stream Buffer */}
          <section className="lg:col-span-5 min-w-0 rounded-xl border border-slate-800 bg-slate-900/95 overflow-hidden shadow-lg">
            <div className="border-b border-slate-800 bg-slate-950/90 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center rounded-md border border-slate-800 bg-slate-900 p-0.5">
                {vm.codePaneTabOptions.map((tab) => {
                  const active = vm.ui.codePaneTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => actions.setCodePaneTab(tab.id)}
                      className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
                        active
                          ? 'bg-amber-400 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                {vm.ui.codePaneTab === 'direct-edit' ? (
                  <button
                    type="button"
                    data-testid="save-manual-html-btn"
                    disabled={!vm.isDraftDirty}
                    onClick={() => actions.saveManualHtml(vm.displayedHtml)}
                    className="px-2.5 py-1 rounded text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 transition-colors"
                  >
                    스냅샷 저장
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => void handleCopyHtml()}
                  className="px-2.5 py-1 rounded text-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
                >
                  {copiedHtml ? '복사됨 ✓' : 'HTML 복사'}
                </button>
              </div>
            </div>

            {vm.ui.codePaneTab === 'direct-edit' ? (
              <div className="oa-editor-wrap">
                <div
                  ref={gutterRef}
                  aria-hidden="true"
                  className="oa-editor-gutter"
                >
                  {vm.codeLines.map((_, idx) => (
                    <div key={idx + 1}>{idx + 1}</div>
                  ))}
                </div>
                <textarea
                  data-testid="html-direct-editor"
                  aria-label="HTML 직접 편집기"
                  spellCheck={false}
                  value={vm.displayedHtml}
                  onKeyDown={handleEditorKeyDown}
                  onScroll={(ev) => {
                    if (gutterRef.current) {
                      gutterRef.current.scrollTop = ev.currentTarget.scrollTop;
                    }
                  }}
                  onChange={(ev) => actions.setManualHtmlDraft(ev.target.value)}
                  className="oa-editor-textarea oa-scroll"
                />
              </div>
            ) : vm.ui.codePaneTab === 'stream-log' ? (
              <pre
                data-testid="html-stream-log"
                className="oa-scroll h-[460px] overflow-auto bg-[#0b101d] p-4 font-mono text-xs text-cyan-200 whitespace-pre-wrap leading-relaxed"
              >
                {vm.doc.streamLog ||
                  '상단에서 "실시간 HTML 생성"을 실행하면 스트리밍 토큰 로그가 실시간으로 표시됩니다.'}
              </pre>
            ) : (
              <div
                data-testid="html-live-source"
                className="oa-scroll h-[460px] overflow-auto bg-[#0b101d] font-mono text-[12.5px] leading-[21px] py-2"
              >
                {vm.codeLines.map((line, idx) => (
                  <div key={idx + 1} className="flex px-3 whitespace-pre">
                    <span className="w-8 pr-3 text-right select-none text-slate-500 shrink-0 text-xs">
                      {idx + 1}
                    </span>
                    <span className="text-slate-100">
                      {line.length > 0 ? line : ' '}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* RIGHT: Live HTML Preview Canvas */}
          <section className="lg:col-span-7 min-w-0 rounded-xl border border-slate-800 bg-slate-900/95 overflow-hidden shadow-lg">
            <div className="border-b border-slate-800 bg-slate-950/90 px-4 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                  실시간 HTML 프리뷰
                </h2>
                <span className="px-2 py-0.5 rounded bg-slate-800 font-mono text-[11px] text-cyan-300">
                  rev.{vm.selectedRevisionEntry?.revision ?? vm.doc.revision}
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 font-mono text-[11px] text-emerald-300">
                  {vm.doc.diagnostics.sectionIds.length} sections ·{' '}
                  {vm.doc.diagnostics.lineCount} lines
                </span>
              </div>

              <div className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 p-0.5">
                {vm.viewportOptions.map((vp) => {
                  const active = vm.ui.previewViewport === vp.id;
                  return (
                    <button
                      key={vp.id}
                      type="button"
                      onClick={() => actions.setPreviewViewport(vp.id)}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
                        active
                          ? 'bg-cyan-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {vp.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {vm.doc.revisions.length > 1 ? (
              <div className="oa-scroll border-b border-slate-800/80 bg-slate-900/90 px-3.5 py-1.5 flex items-center gap-1.5 overflow-x-auto text-[11px] font-mono">
                <span className="text-slate-400 shrink-0">히스토리:</span>
                {vm.doc.revisions.slice(-8).map((rev) => {
                  const active =
                    (vm.ui.selectedRevision ?? vm.doc.revision) ===
                    rev.revision;
                  return (
                    <button
                      key={rev.revision}
                      type="button"
                      onClick={() =>
                        actions.selectRevision(
                          rev.revision === vm.doc.revision ? null : rev.revision
                        )
                      }
                      className={`px-2 py-0.5 rounded border shrink-0 transition-colors ${
                        active
                          ? 'border-cyan-500/45 bg-cyan-500/15 text-cyan-200 font-semibold'
                          : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
                      }`}
                      title={rev.summary}
                    >
                      r{rev.revision} ({rev.origin})
                    </button>
                  );
                })}
              </div>
            ) : null}

            <div className="bg-slate-950">
              <div className={previewWidthClass}>
                <iframe
                  title="OpenAI OAuth WebMCP Live HTML Preview"
                  data-testid="html-live-preview"
                  sandbox="allow-scripts"
                  srcDoc={vm.previewSrcDoc}
                  className="w-full h-[460px] bg-slate-950 border-0"
                />
              </div>
            </div>
          </section>
        </div>

        {/* ZONE 3: Embedded WebMCP Control Plane & Protocol Trace */}
        <section className="rounded-xl border border-slate-800 bg-slate-900/95 overflow-hidden shadow-lg">
          <div className="border-b border-slate-800 bg-slate-950/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {vm.webmcpConsoleTabOptions.map((tab) => {
                const active = vm.ui.webmcpConsoleTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => actions.setWebMCPConsoleTab(tab.id)}
                    className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                      active
                        ? 'bg-cyan-500 text-slate-950 font-semibold'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-mono text-[11px] text-slate-400">
                native document.modelContext:{' '}
                <strong className="text-slate-200">
                  {String(vm.webmcp.nativeSupported)}
                </strong>
              </span>
              <button
                type="button"
                data-testid="toggle-webmcp-scope-btn"
                onClick={() =>
                  actions.toggleWebMCPScope(!vm.webmcp.scopeMounted)
                }
                className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                  vm.webmcp.scopeMounted
                    ? 'border-amber-500/45 bg-amber-950/35 text-amber-200 hover:bg-amber-950/60'
                    : 'border-emerald-500/45 bg-emerald-950/35 text-emerald-200 hover:bg-emerald-950/60'
                }`}
              >
                {vm.webmcp.scopeMounted
                  ? 'WebMCP Scope 해제 (Unmount)'
                  : 'WebMCP Scope 마운트'}
              </button>
            </div>
          </div>

          <div className="p-4">
            {vm.ui.webmcpConsoleTab === 'tools' ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div
                  data-testid="webmcp-tool-list"
                  className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                >
                  {vm.webmcp.registeredTools.length === 0 ? (
                    <div className="sm:col-span-2 rounded-lg border border-slate-800 bg-slate-950 p-4 text-xs text-slate-400">
                      WebMCP 스코프가 언마운트(AbortSignal)되어 등록된 브라우저
                      도구가 없습니다.
                    </div>
                  ) : (
                    vm.webmcp.registeredTools.map((tool) => (
                      <div
                        key={tool.name}
                        className="rounded-lg border border-slate-800 bg-slate-950/85 p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <code className="font-mono text-xs font-bold text-cyan-300">
                            {tool.name}
                          </code>
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-300">
                            {tool.readOnlyHint ? 'readOnly' : 'mutating'}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          {tool.description}
                        </p>
                      </div>
                    ))
                  )}
                </div>

                <div className="lg:col-span-5 rounded-lg border border-slate-800 bg-slate-950/85 p-3.5 space-y-3">
                  <div className="text-xs font-bold text-white">
                    직접 WebMCP 도구 호출 테스트
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {vm.themeOptions.map((theme) => (
                      <button
                        key={theme.id}
                        type="button"
                        disabled={!vm.webmcp.scopeMounted}
                        onClick={() =>
                          actions.invokeWebMCPTool('html.setTheme', {
                            themeId: theme.id,
                          })
                        }
                        className="px-2.5 py-1 rounded text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-200 transition-colors"
                      >
                        테마: {theme.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid="webmcp-add-section-btn"
                      disabled={!vm.webmcp.scopeMounted}
                      onClick={() =>
                        actions.invokeWebMCPTool('html.upsertSection', {
                          sectionId: 'webmcp-callout',
                          summary: 'WebMCP 콘솔 배너 섹션 추가',
                          html: '<p class="eyebrow">WEBMCP INJECTED</p><h3>호스트 WebMCP 도구로 실시간 삽입된 섹션</h3><p class="lead">이 블록은 @context-action/webmcp 스코프를 통해 DOM HTML 소스와 프리뷰에 즉시 반영되었습니다.</p>',
                        })
                      }
                      className="px-3 py-1.5 rounded-md text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 transition-colors"
                    >
                      + WebMCP 섹션 삽입
                    </button>
                    <button
                      type="button"
                      disabled={!vm.webmcp.scopeMounted}
                      onClick={() =>
                        actions.invokeWebMCPTool('html.captureSnapshot', {
                          label: 'WebMCP 수동 체크포인트',
                        })
                      }
                      className="px-3 py-1.5 rounded-md text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-slate-700 text-slate-200 transition-colors"
                    >
                      스냅샷 캡처
                    </button>
                  </div>
                </div>
              </div>
            ) : vm.ui.webmcpConsoleTab === 'trace' ? (
              <div
                data-testid="webmcp-trace-list"
                className="oa-scroll max-h-64 overflow-y-auto space-y-2"
              >
                {vm.webmcp.traces.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    아직 WebMCP 호출 기록이 없습니다. 상단 실시간 HTML 생성이나
                    WebMCP 테스트 버튼을 눌러보세요.
                  </p>
                ) : (
                  vm.webmcp.traces.map((trace) => (
                    <div
                      key={trace.id}
                      className="rounded-lg border border-slate-800 bg-slate-950/90 px-3 py-2 text-xs space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-bold text-cyan-300">
                          {trace.toolName}{' '}
                          <span className="text-slate-400 font-normal">
                            ({trace.origin})
                          </span>
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                            trace.status === 'ok'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-200'
                          }`}
                        >
                          {trace.status} · {trace.durationMs}ms
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-400 truncate">
                        args: {trace.argsPreview}
                      </div>
                      <div className="font-mono text-[11px] text-emerald-200/90 truncate">
                        result: {trace.resultPreview}
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div
                data-testid="oauth-protocol-details"
                className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono"
              >
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-1.5">
                  <div className="font-sans font-bold text-slate-200">
                    SIWC OIDC & PKCE 상태
                  </div>
                  <div className="text-slate-400">
                    discovery: {vm.siwcEndpoints.discoveryUrl}
                  </div>
                  <div className="text-slate-400">
                    jwks: {vm.siwcEndpoints.jwksUri}
                  </div>
                  <div className="text-cyan-300 break-all">
                    code_challenge (S256):{' '}
                    {vm.auth.pendingPkce?.codeChallenge ?? '(미생성)'}
                  </div>
                  <div className="text-slate-300 break-all">
                    state: {vm.auth.pendingPkce?.state ?? '(미생성)'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-1.5">
                  <div className="font-sans font-bold text-slate-200">
                    연결된 토큰 클레임 (Display-Only Decode)
                  </div>
                  {vm.auth.claims ? (
                    <pre className="text-emerald-300 text-[11px] overflow-x-auto">
                      {JSON.stringify(vm.auth.claims, null, 2)}
                    </pre>
                  ) : (
                    <p className="font-sans text-slate-400">
                      연결된 OIDC ID 토큰 클레임이 없습니다.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
