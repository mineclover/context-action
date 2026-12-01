import { stringifyToolContent } from '@context-action/tool-protocol';
import {
  createWebMCPToolScope,
  currentWebMCPProfile,
} from '@context-action/webmcp';
import { type ReactNode, useCallback, useEffect, useRef } from 'react';
import {
  analyzeHtmlDocument,
  appendStudioCss,
  applyStudioThemeToHtml,
  buildSiwcAuthorizeUrl,
  createDefaultSiwcConfig,
  decodeJwtPayloadUnsafe,
  STUDIO_THEME_PRESETS,
  upsertHtmlSection,
} from '../business/oauth-html-studio-rules';
import type {
  HtmlRevisionEntry,
  HtmlRevisionOrigin,
  HtmlStudioToolName,
  StudioThemeId,
  WebMCPTraceEvent,
} from '../business/oauth-html-studio-types';
import {
  useStudioBusinessCommandHandler,
  useStudioBusinessGuard,
  useStudioLayoutCommandHandler,
  useStudioRuntimeController,
  useStudioStore,
} from '../contexts/OpenAIOAuthHtmlStudioContexts';
import {
  ALL_HTML_STUDIO_TOOLS,
  clearPkceTransaction,
  exchangeSiwcCodeForToken,
  fetchCentralAuthBffSession,
  generatePkceTransaction,
  type HtmlStreamRunner,
  loadPkceTransaction,
  logoutCentralAuthBff,
  probeOpenAIOAuthProxy,
  requestCentralAuthBffAuthorize,
  runOpenAIOAuthHtmlStream,
  savePkceTransaction,
  WEBMCP_IFRAME_CHANNEL,
  WEBMCP_IFRAME_RESPONSE_CHANNEL,
} from '../runtime/openaiOAuthHtmlRuntime';

function previewText(value: unknown, maxLen = 140): string {
  const raw =
    typeof value === 'string' ? value : (JSON.stringify(value ?? {}) ?? '');
  return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw;
}

export function OpenAIOAuthHtmlStudioHandlerRegistry({
  children,
  htmlStreamRunner = runOpenAIOAuthHtmlStream,
}: {
  children: ReactNode;
  htmlStreamRunner?: HtmlStreamRunner;
}) {
  const controller = useStudioRuntimeController();
  const authStore = useStudioStore('auth');
  const documentStore = useStudioStore('document');
  const webmcpStore = useStudioStore('webmcp');
  const uiStore = useStudioStore('ui');

  const streamAbortRef = useRef<AbortController | null>(null);
  const traceSeqRef = useRef(0);
  const mutationOriginRef = useRef<HtmlRevisionOrigin>('webmcp-host');

  const appendTrace = useCallback(
    (event: {
      readonly toolCallId: string;
      readonly toolName: HtmlStudioToolName;
      readonly origin: 'ai-agent' | 'host-console' | 'iframe-bridge';
      readonly status: 'ok' | 'error';
      readonly durationMs: number;
      readonly summary: string;
      readonly argsPreview: string;
      readonly resultPreview: string;
    }) => {
      traceSeqRef.current += 1;
      const item: WebMCPTraceEvent = {
        id: `trace-${traceSeqRef.current}-${Date.now()}`,
        ...event,
        timestamp: Date.now(),
      };
      const prev = webmcpStore.getValue();
      webmcpStore.setValue({
        ...prev,
        traces: [item, ...prev.traces].slice(0, 60),
      });
    },
    [webmcpStore]
  );

  // Build canonical ToolManagementInterface wired into Studio trace store
  const buildObservedToolManager = useCallback(
    () =>
      controller.runtime.asToolManager({
        onToolSettled: ({
          toolCallId,
          toolName,
          origin,
          args,
          result,
          durationMs,
        }) => {
          const textOut = result.isError
            ? (result.error?.message ?? 'Error')
            : result.structuredContent !== undefined
              ? JSON.stringify(result.structuredContent)
              : stringifyToolContent(result.content);
          appendTrace({
            toolCallId,
            toolName,
            origin,
            status: result.isError ? 'error' : 'ok',
            durationMs,
            summary: `${toolName} (${origin})`,
            argsPreview: previewText(args, 120),
            resultPreview: previewText(textOut, 160),
          });
        },
      }),
    [appendTrace, controller.runtime]
  );

  // Sync runtime origin into SIWC redirectUri on browser mount
  useEffect(() => {
    if (typeof window === 'undefined' || !window.location?.origin) return;
    const prevAuth = authStore.getValue();
    const updatedConfig = createDefaultSiwcConfig(window.location.origin);
    if (prevAuth.siwcConfig.redirectUri !== updatedConfig.redirectUri) {
      authStore.setValue({
        ...prevAuth,
        siwcConfig: {
          ...prevAuth.siwcConfig,
          redirectUri: updatedConfig.redirectUri,
        },
      });
    }

    // Check URL search parameters for Central Auth BFF redirect (?siwc=connected) or raw code callback
    const params = new URLSearchParams(window.location.search);
    if (params.get('siwc') === 'connected') {
      const targetBff = authStore.getValue().siwcConfig.bffBaseUrl;
      void fetchCentralAuthBffSession(targetBff)
        .then((session) => {
          const prev = authStore.getValue();
          authStore.setValue({
            ...prev,
            mode: 'siwc-pkce',
            bffSession: session,
            status: session.authenticated ? 'connected' : 'disconnected',
            claims: session.authenticated
              ? {
                  ...(session.email ? { email: session.email } : {}),
                  ...(session.name ? { name: session.name } : {}),
                  ...(session.plan ? { plan: session.plan } : {}),
                  ...(session.userKey ? { sub: session.userKey } : {}),
                }
              : prev.claims,
            statusMessage: session.authenticated
              ? `Central Auth BFF 세션 연결됨 (${session.email ?? session.userKey})`
              : 'Central Auth BFF 세션이 아직 연결되지 않았습니다.',
            error: null,
          });
        })
        .catch((err) => {
          authStore.setValue({
            ...authStore.getValue(),
            status: 'error',
            error: err instanceof Error ? err.message : String(err),
          });
        });
    }

    const code = params.get('code');
    const state = params.get('state');
    const pendingTx = loadPkceTransaction();
    if (code && state && pendingTx && pendingTx.state === state) {
      clearPkceTransaction();
      authStore.setValue({
        ...authStore.getValue(),
        mode: 'siwc-pkce',
        status: 'checking',
        pendingPkce: pendingTx,
        statusMessage:
          'Sign in with ChatGPT 인증 코드를 토큰으로 교환하는 중...',
      });
      void exchangeSiwcCodeForToken(
        authStore.getValue().siwcConfig,
        code,
        pendingTx.codeVerifier
      )
        .then((tokens) => {
          const claims = tokens.idToken
            ? decodeJwtPayloadUnsafe(tokens.idToken)
            : null;
          authStore.setValue({
            ...authStore.getValue(),
            status: 'connected',
            bearerAccessToken: tokens.accessToken,
            idToken: tokens.idToken ?? '',
            claims,
            pendingPkce: null,
            error: null,
            statusMessage: `SIWC OAuth 토큰 연결 완료 (${claims?.email ?? claims?.sub ?? 'authenticated'})`,
          });
        })
        .catch((err) => {
          authStore.setValue({
            ...authStore.getValue(),
            status: 'error',
            pendingPkce: null,
            error:
              err instanceof Error
                ? err.message
                : 'SIWC 토큰 교환 중 오류가 발생했습니다.',
          });
        });
    }
  }, [authStore]);

  // Register all 6 HTML Studio tools onto ActionRegister
  useEffect(() => {
    const commitHtmlMutation = (
      nextHtml: string,
      summary: string,
      themeIdOverride?: StudioThemeId
    ) => {
      const prev = documentStore.getValue();
      const nextRevision = prev.revision + 1;
      const detectedThemeMatch = nextHtml.match(/data-theme=["']([^"']+)["']/i);
      const rawTheme = detectedThemeMatch?.[1] as StudioThemeId | undefined;
      const nextThemeId =
        themeIdOverride ??
        (rawTheme && rawTheme in STUDIO_THEME_PRESETS
          ? rawTheme
          : prev.themeId);
      const webmcpMounted = webmcpStore.getValue().scopeMounted;
      const diagnostics = analyzeHtmlDocument(nextHtml, webmcpMounted);
      const entry: HtmlRevisionEntry = {
        revision: nextRevision,
        source: nextHtml,
        summary,
        origin: mutationOriginRef.current,
        timestamp: Date.now(),
      };
      documentStore.setValue({
        ...prev,
        html: nextHtml,
        revision: nextRevision,
        revisions: [...prev.revisions, entry].slice(-40),
        diagnostics,
        themeId: nextThemeId,
        streamingPreviewHtml: null,
      });
      const currentUi = uiStore.getValue();
      if (currentUi.selectedRevision !== null) {
        uiStore.setValue({
          ...currentUi,
          selectedRevision: null,
        });
      }
      return { revision: nextRevision, diagnostics, themeId: nextThemeId };
    };

    const unregisters = [
      controller.runtime.registerHandler('html.getDocument', () => {
        const doc = documentStore.getValue();
        return {
          revision: doc.revision,
          themeId: doc.themeId,
          sectionIds: doc.diagnostics.sectionIds,
          lineCount: doc.diagnostics.lineCount,
          html: doc.html,
        };
      }),

      controller.runtime.registerHandler('html.setDocument', (payload) => {
        const meta = commitHtmlMutation(
          payload.html,
          payload.summary ?? '전체 HTML 문서 업데이트'
        );
        return {
          revision: meta.revision,
          themeId: meta.themeId,
          sectionIds: meta.diagnostics.sectionIds,
          lineCount: meta.diagnostics.lineCount,
        };
      }),

      controller.runtime.registerHandler('html.upsertSection', (payload) => {
        const prev = documentStore.getValue();
        const updated = upsertHtmlSection(
          prev.html,
          payload.sectionId,
          payload.html
        );
        const meta = commitHtmlMutation(
          updated.html,
          payload.summary ?? `섹션 ${updated.mode}: ${payload.sectionId}`
        );
        return {
          sectionId: payload.sectionId,
          mode: updated.mode,
          revision: meta.revision,
          sectionIds: meta.diagnostics.sectionIds,
        };
      }),

      controller.runtime.registerHandler('html.updateStyles', (payload) => {
        const prev = documentStore.getValue();
        const nextHtml = appendStudioCss(prev.html, payload.css);
        const meta = commitHtmlMutation(
          nextHtml,
          payload.summary ?? '커스텀 CSS 스타일 반영'
        );
        return {
          revision: meta.revision,
          byteLength: meta.diagnostics.byteLength,
        };
      }),

      controller.runtime.registerHandler('html.setTheme', (payload) => {
        const prev = documentStore.getValue();
        const nextHtml = applyStudioThemeToHtml(prev.html, payload.themeId);
        const meta = commitHtmlMutation(
          nextHtml,
          `테마 전환 → ${payload.themeId}`,
          payload.themeId
        );
        return {
          themeId: meta.themeId,
          revision: meta.revision,
        };
      }),

      controller.runtime.registerHandler('html.captureSnapshot', (payload) => {
        const prev = documentStore.getValue();
        const nextRevision = prev.revision + 1;
        const label = payload.label?.trim() || `WebMCP 스냅샷 #${nextRevision}`;
        const entry: HtmlRevisionEntry = {
          revision: nextRevision,
          source: prev.html,
          summary: label,
          origin: mutationOriginRef.current,
          timestamp: Date.now(),
        };
        documentStore.setValue({
          ...prev,
          revision: nextRevision,
          revisions: [...prev.revisions, entry].slice(-40),
        });
        return {
          revision: nextRevision,
          label,
          sectionCount: prev.diagnostics.sectionIds.length,
        };
      }),
    ];

    return () => {
      for (const unregister of unregisters) unregister();
    };
  }, [controller.runtime, documentStore, uiStore, webmcpStore]);

  // Mount/unmount Embedded WebMCP Scope (+ optional native document.modelContext)
  useEffect(() => {
    const syncTools = () => {
      const views = controller.runtime.embeddedHost
        .getSnapshot()
        .map((item) => item.view);
      const prev = webmcpStore.getValue();
      webmcpStore.setValue({
        ...prev,
        registeredTools: views,
      });
    };
    const unsubscribeHost =
      controller.runtime.embeddedHost.subscribe(syncTools);
    syncTools();

    return () => {
      unsubscribeHost();
    };
  }, [controller.runtime.embeddedHost, webmcpStore]);

  const scopeMountedRef = useRef(true);
  useEffect(() => {
    let disposed = false;
    let activeAbortController: AbortController | null = null;
    const toolManager = buildObservedToolManager();
    const nativeSupported =
      typeof globalThis.document !== 'undefined' &&
      currentWebMCPProfile.isSupported(globalThis.document);

    const mountScopes = async () => {
      const ac = new AbortController();
      activeAbortController = ac;

      const scope = await createWebMCPToolScope(toolManager, {
        sessionId: 'openai-oauth-html-studio',
        toolNames: ALL_HTML_STUDIO_TOOLS,
        document: controller.runtime.embeddedHost.document,
        signal: ac.signal,
      });
      if (disposed || ac.signal.aborted) {
        scope.dispose();
        return;
      }

      if (nativeSupported && typeof globalThis.document !== 'undefined') {
        try {
          const nativeScope = await createWebMCPToolScope(toolManager, {
            sessionId: 'openai-oauth-html-studio-native',
            toolNames: ALL_HTML_STUDIO_TOOLS,
            signal: ac.signal,
          });
          if (disposed || ac.signal.aborted) {
            nativeScope.dispose();
          }
        } catch {
          // Ignore optional experimental browser modelContext errors
        }
      }

      const prev = webmcpStore.getValue();
      webmcpStore.setValue({
        ...prev,
        nativeSupported,
      });
    };

    const refreshMount = (mounted: boolean) => {
      scopeMountedRef.current = mounted;
      activeAbortController?.abort();
      activeAbortController = null;
      if (mounted && !disposed) {
        void mountScopes();
      }
    };

    refreshMount(webmcpStore.getValue().scopeMounted);

    // Subscribe to scopeMounted changes in webmcpStore safely
    const unsubStore = webmcpStore.subscribe(() => {
      const mounted = webmcpStore.getValue().scopeMounted;
      if (mounted !== scopeMountedRef.current) {
        refreshMount(mounted);
      }
    });

    return () => {
      disposed = true;
      unsubStore();
      activeAbortController?.abort();
      activeAbortController = null;
      streamAbortRef.current?.abort();
    };
  }, [
    buildObservedToolManager,
    controller.runtime.embeddedHost.document,
    webmcpStore,
  ]);

  // Listen to sandboxed iframe postMessage bridge for embedded WebMCP calls
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onMessage = async (event: MessageEvent) => {
      const data = event.data as {
        channel?: string;
        id?: string;
        kind?: 'list' | 'call';
        name?: string;
        args?: Record<string, unknown>;
      } | null;
      if (!data || data.channel !== WEBMCP_IFRAME_CHANNEL || !data.id) {
        return;
      }

      const reply = (payload: {
        ok: boolean;
        result?: unknown;
        error?: string;
      }) => {
        if (
          event.source &&
          typeof (event.source as Window).postMessage === 'function'
        ) {
          (event.source as Window).postMessage(
            {
              channel: WEBMCP_IFRAME_RESPONSE_CHANNEL,
              id: data.id,
              ...payload,
            },
            '*'
          );
        }
      };

      if (data.kind === 'list') {
        const list = controller.runtime.embeddedHost
          .getSnapshot()
          .map((item) => item.view.name);
        reply({ ok: true, result: list });
        return;
      }

      if (data.kind === 'call' && typeof data.name === 'string') {
        const toolName = data.name as HtmlStudioToolName;
        const toolManager = buildObservedToolManager();
        mutationOriginRef.current = 'webmcp-iframe';
        try {
          const result = await toolManager.executeModelToolCall(
            {
              id: data.id,
              name: toolName,
              arguments: data.args ?? {},
            },
            {
              context: {
                source: 'iframe',
                mode: 'agent',
                sessionId: 'iframe-bridge',
                metadata: { origin: 'iframe-bridge' },
              },
            }
          );
          if (result.isError) {
            reply({
              ok: false,
              error: result.error?.message ?? 'WebMCP call failed',
            });
          } else {
            reply({
              ok: true,
              result:
                result.structuredContent ??
                stringifyToolContent(result.content),
            });
          }
        } catch (err) {
          reply({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        } finally {
          mutationOriginRef.current = 'webmcp-host';
        }
      }
    };

    window.addEventListener('message', onMessage);
    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, [buildObservedToolManager, controller.runtime.embeddedHost]);

  // Action Guards (priority: 100)
  useStudioBusinessGuard(
    'generateLiveHtml',
    (payload, ctl) => {
      if (!payload.prompt.trim()) {
        ctl.abort('실시간 HTML 생성을 위한 프롬프트를 입력해 주세요.');
        return;
      }
      if (documentStore.getValue().streaming) {
        ctl.abort('이미 실시간 HTML 생성 스트림이 실행 중입니다.');
      }
    },
    { priority: 100 }
  );

  // Business Command Handlers
  useStudioBusinessCommandHandler('setConnectionMode', (payload) => {
    const prev = authStore.getValue();
    authStore.setValue({
      ...prev,
      mode: payload.mode,
      error: null,
      statusMessage:
        payload.mode === 'openai-oauth-proxy'
          ? "로컬 openai-oauth 프록시('npx openai-oauth@latest') 연결을 사용합니다."
          : payload.mode === 'siwc-pkce'
            ? 'OpenAI Sign in with ChatGPT (OAuth 2.0 PKCE S256 + OIDC) 흐름을 사용합니다.'
            : '외부 인증 없이 즉시 동작하는 오프라인 실시간 스트리밍 + WebMCP 데모 모드입니다.',
    });
  });

  useStudioBusinessCommandHandler('setProxyBaseUrl', (payload) => {
    authStore.setValue({
      ...authStore.getValue(),
      proxyBaseUrl: payload.baseUrl,
      error: null,
    });
  });

  useStudioBusinessCommandHandler('setSelectedModel', (payload) => {
    authStore.setValue({
      ...authStore.getValue(),
      model: payload.model,
    });
  });

  useStudioBusinessCommandHandler('probeOAuthProxy', async () => {
    const prev = authStore.getValue();
    authStore.setValue({
      ...prev,
      status: 'checking',
      error: null,
      statusMessage: `${prev.proxyBaseUrl} 모델 엔드포인트 확인 중...`,
    });
    const probe = await probeOpenAIOAuthProxy(prev.proxyBaseUrl);
    if (probe.reachable) {
      authStore.setValue({
        ...authStore.getValue(),
        status: 'connected',
        discoveredModels:
          probe.models.length > 0
            ? [...probe.models]
            : authStore.getValue().discoveredModels,
        model: probe.models[0] ?? authStore.getValue().model,
        statusMessage: probe.message,
        error: null,
      });
    } else {
      authStore.setValue({
        ...authStore.getValue(),
        status: 'error',
        error: probe.message,
        statusMessage: 'openai-oauth 로컬 프록시에 연결할 수 없습니다.',
      });
    }
  });

  useStudioBusinessCommandHandler('updateSiwcConfig', (payload) => {
    const prev = authStore.getValue();
    authStore.setValue({
      ...prev,
      siwcConfig: {
        ...prev.siwcConfig,
        ...payload,
      },
      error: null,
    });
  });

  useStudioBusinessCommandHandler('startSiwcPkceLogin', async () => {
    const prev = authStore.getValue();
    if (!prev.siwcConfig.clientId.trim()) {
      authStore.setValue({
        ...prev,
        status: 'error',
        error: 'SIWC Client ID (oaiapp_...)를 입력해 주세요.',
      });
      return;
    }

    const tx = await generatePkceTransaction();
    savePkceTransaction(tx);
    const authorizeUrl = buildSiwcAuthorizeUrl(prev.siwcConfig, tx);
    authStore.setValue({
      ...prev,
      mode: 'siwc-pkce',
      status: 'authorizing',
      pendingPkce: tx,
      lastAuthorizeUrl: authorizeUrl,
      error: null,
      statusMessage:
        'PKCE(S256) challenge 및 state/nonce 생성 완료. 생성된 URL로 ChatGPT 로그인 페이지에 이동할 수 있습니다.',
    });
  });

  useStudioBusinessCommandHandler('completeSiwcCallback', async (payload) => {
    const prev = authStore.getValue();
    const pendingTx = prev.pendingPkce ?? loadPkceTransaction();
    if (!pendingTx || pendingTx.state !== payload.state) {
      authStore.setValue({
        ...prev,
        status: 'error',
        error: 'PKCE OAuth state가 일치하지 않거나 세션이 만료되었습니다.',
      });
      return;
    }
    try {
      const tokens = await exchangeSiwcCodeForToken(
        prev.siwcConfig,
        payload.code,
        pendingTx.codeVerifier
      );
      clearPkceTransaction();
      const claims = tokens.idToken
        ? decodeJwtPayloadUnsafe(tokens.idToken)
        : null;
      authStore.setValue({
        ...authStore.getValue(),
        status: 'connected',
        bearerAccessToken: tokens.accessToken,
        idToken: tokens.idToken ?? '',
        claims,
        pendingPkce: null,
        error: null,
        statusMessage: `SIWC 인증 완료 (${claims?.email ?? claims?.sub ?? 'token active'})`,
      });
    } catch (err) {
      authStore.setValue({
        ...authStore.getValue(),
        status: 'error',
        error:
          err instanceof Error
            ? err.message
            : 'SIWC 토큰 교환 중 오류가 발생했습니다.',
      });
    }
  });

  useStudioBusinessCommandHandler('setManualBearerToken', (payload) => {
    const prev = authStore.getValue();
    const trimmed = payload.token.trim();
    const claims = payload.idToken
      ? decodeJwtPayloadUnsafe(payload.idToken)
      : trimmed.split('.').length === 3
        ? decodeJwtPayloadUnsafe(trimmed)
        : null;
    authStore.setValue({
      ...prev,
      status: trimmed ? 'connected' : 'disconnected',
      bearerAccessToken: trimmed,
      idToken: payload.idToken ?? '',
      claims,
      error: null,
      statusMessage: trimmed
        ? 'SIWC Bearer Access Token이 세션에 연결되었습니다.'
        : 'Bearer 토큰이 제거되었습니다.',
    });
  });

  useStudioBusinessCommandHandler('disconnectOAuth', () => {
    clearPkceTransaction();
    const prev = authStore.getValue();
    authStore.setValue({
      ...prev,
      status: 'disconnected',
      bearerAccessToken: '',
      idToken: '',
      claims: null,
      bffSession: null,
      pendingPkce: null,
      lastAuthorizeUrl: null,
      error: null,
      statusMessage: 'OAuth 세션이 초기화되었습니다.',
    });
  });

  useStudioBusinessCommandHandler('checkCentralAuthBffSession', async () => {
    const prev = authStore.getValue();
    authStore.setValue({
      ...prev,
      status: 'checking',
      error: null,
      statusMessage: `Central Auth BFF(${prev.siwcConfig.bffBaseUrl}) 세션 확인 중...`,
    });
    try {
      const session = await fetchCentralAuthBffSession(
        prev.siwcConfig.bffBaseUrl
      );
      const cur = authStore.getValue();
      authStore.setValue({
        ...cur,
        bffSession: session,
        status: session.authenticated ? 'connected' : 'disconnected',
        claims: session.authenticated
          ? {
              ...(session.email ? { email: session.email } : {}),
              ...(session.name ? { name: session.name } : {}),
              ...(session.plan ? { plan: session.plan } : {}),
              ...(session.userKey ? { sub: session.userKey } : {}),
            }
          : cur.claims,
        statusMessage: session.authenticated
          ? `Central Auth BFF 연결됨 (${session.email ?? session.userKey} · 잔여 쿼터 ${session.quota?.remaining ?? '-'})`
          : `Central Auth BFF 응답 확인됨 (미인증 상태 · 잔여 한도 ${session.quota?.limit ?? '-'})`,
        error: null,
      });
    } catch (err) {
      authStore.setValue({
        ...authStore.getValue(),
        status: 'error',
        error:
          err instanceof Error
            ? err.message
            : 'Central Auth BFF 연결에 실패했습니다.',
      });
    }
  });

  useStudioBusinessCommandHandler('startCentralAuthBffLogin', async () => {
    const prev = authStore.getValue();
    authStore.setValue({
      ...prev,
      mode: 'siwc-pkce',
      status: 'checking',
      error: null,
    });
    try {
      const res = await requestCentralAuthBffAuthorize(
        prev.siwcConfig.bffBaseUrl
      );
      const cur = authStore.getValue();
      authStore.setValue({
        ...cur,
        mode: 'siwc-pkce',
        status: 'authorizing',
        lastAuthorizeUrl: res.authorizeUrl,
        pendingPkce: {
          state: res.state,
          nonce: '(server-managed)',
          codeVerifier: '(server-managed-httponly)',
          codeChallenge: res.codeChallenge,
          createdAt: Date.now(),
        },
        statusMessage:
          'Central Auth BFF가 서버 측 PKCE(S256) 트랜잭션을 생성했습니다.',
        error: null,
      });
    } catch (err) {
      authStore.setValue({
        ...authStore.getValue(),
        status: 'error',
        error:
          err instanceof Error
            ? err.message
            : 'Central Auth BFF PKCE 시작에 실패했습니다.',
      });
    }
  });

  useStudioBusinessCommandHandler('logoutCentralAuthBffSession', async () => {
    const prev = authStore.getValue();
    try {
      await logoutCentralAuthBff(prev.siwcConfig.bffBaseUrl);
    } catch {
      // Ignore network errors on logout cleanup
    }
    authStore.setValue({
      ...authStore.getValue(),
      bffSession: { authenticated: false },
      status: 'disconnected',
      claims: null,
      pendingPkce: null,
      lastAuthorizeUrl: null,
      error: null,
      statusMessage: 'Central Auth BFF 세션에서 로그아웃되었습니다.',
    });
  });

  useStudioBusinessCommandHandler('generateLiveHtml', async (payload) => {
    streamAbortRef.current?.abort();
    const ac = new AbortController();
    streamAbortRef.current = ac;

    const auth = authStore.getValue();
    const doc = documentStore.getValue();
    documentStore.setValue({
      ...doc,
      streaming: true,
      streamingPreviewHtml: null,
      streamLog: '',
      generationError: null,
    });

    const toolManager = buildObservedToolManager();
    mutationOriginRef.current = 'ai-stream';

    try {
      const response = await htmlStreamRunner({
        mode: auth.mode,
        prompt: payload.prompt.trim(),
        model: auth.model,
        proxyBaseUrl: auth.proxyBaseUrl,
        bearerAccessToken: auth.bearerAccessToken,
        responsesApiUrl: auth.siwcConfig.responsesApiUrl,
        bffBaseUrl: auth.siwcConfig.bffBaseUrl,
        bffAuthenticated: Boolean(auth.bffSession?.authenticated),
        currentHtml: doc.html,
        toolManager,
        signal: ac.signal,
        sessionId: `oauth-html-${Date.now()}`,
        onTextDelta: (_delta, accumulated) => {
          const cur = documentStore.getValue();
          documentStore.setValue({
            ...cur,
            streamLog: accumulated,
          });
        },
        onHtmlPreviewCandidate: (candidate) => {
          const cur = documentStore.getValue();
          documentStore.setValue({
            ...cur,
            streamingPreviewHtml: candidate,
          });
        },
      });

      if (ac.signal.aborted) return;

      const settled = documentStore.getValue();
      documentStore.setValue({
        ...settled,
        streaming: false,
        streamingPreviewHtml: null,
        lastSummary: `${response.summaryText} (도구 ${response.toolCallCount}회)`,
        generationError: null,
      });
    } catch (error) {
      if (ac.signal.aborted) {
        const cur = documentStore.getValue();
        documentStore.setValue({
          ...cur,
          streaming: false,
          streamingPreviewHtml: null,
        });
        return;
      }
      const message =
        error instanceof Error
          ? error.message
          : '실시간 HTML 생성 중 오류가 발생했습니다.';
      const cur = documentStore.getValue();
      documentStore.setValue({
        ...cur,
        streaming: false,
        streamingPreviewHtml: null,
        generationError: message,
      });
    } finally {
      mutationOriginRef.current = 'webmcp-host';
    }
  });

  useStudioBusinessCommandHandler('stopGeneration', () => {
    streamAbortRef.current?.abort();
    const cur = documentStore.getValue();
    documentStore.setValue({
      ...cur,
      streaming: false,
      streamingPreviewHtml: null,
    });
  });

  useStudioBusinessCommandHandler('saveManualHtml', async (payload) => {
    const toolManager = buildObservedToolManager();
    mutationOriginRef.current = 'manual';
    try {
      await toolManager.executeModelToolCall(
        {
          id: `manual-${Date.now()}`,
          name: 'html.setDocument',
          arguments: {
            html: payload.html,
            summary: payload.summary ?? '직접 HTML 소스 수정 및 스냅샷 저장',
          },
        },
        {
          context: {
            source: 'local',
            mode: 'direct',
            sessionId: 'manual-html-editor',
          },
        }
      );
      uiStore.setValue({
        ...uiStore.getValue(),
        manualDraft: null,
      });
    } finally {
      mutationOriginRef.current = 'webmcp-host';
    }
  });

  useStudioBusinessCommandHandler('invokeWebMCPTool', async (payload) => {
    const origin = payload.origin ?? 'host-console';
    mutationOriginRef.current =
      origin === 'iframe-bridge' ? 'webmcp-iframe' : 'webmcp-host';
    try {
      await controller.runtime.embeddedHost.invokeTool(
        payload.toolName,
        payload.args
      );
    } catch (err) {
      appendTrace({
        toolCallId: `host-err-${Date.now()}`,
        toolName: payload.toolName,
        origin,
        status: 'error',
        durationMs: 0,
        summary: `${payload.toolName} 호출 실패`,
        argsPreview: previewText(payload.args, 120),
        resultPreview: err instanceof Error ? err.message : String(err),
      });
    } finally {
      mutationOriginRef.current = 'webmcp-host';
    }
  });

  useStudioBusinessCommandHandler('toggleWebMCPScope', (payload) => {
    const prev = webmcpStore.getValue();
    webmcpStore.setValue({
      ...prev,
      scopeMounted: payload.mounted,
    });
    const prevDoc = documentStore.getValue();
    documentStore.setValue({
      ...prevDoc,
      diagnostics: analyzeHtmlDocument(prevDoc.html, payload.mounted),
    });
  });

  useStudioBusinessCommandHandler('resetStudio', () => {
    streamAbortRef.current?.abort();
    documentStore.setValue(controller.getInitialDocumentState());
    uiStore.setValue(controller.getInitialUiState());
    const prevWebmcp = webmcpStore.getValue();
    webmcpStore.setValue({
      ...prevWebmcp,
      traces: [],
    });
  });

  // Layout Command Handlers
  useStudioLayoutCommandHandler('setCodePaneTab', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      codePaneTab: payload.tab,
    });
  });

  useStudioLayoutCommandHandler('setWebMCPConsoleTab', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      webmcpConsoleTab: payload.tab,
    });
  });

  useStudioLayoutCommandHandler('setPreviewViewport', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      previewViewport: payload.viewport,
    });
  });

  useStudioLayoutCommandHandler('setManualHtmlDraft', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      manualDraft: payload.draft,
    });
  });

  useStudioLayoutCommandHandler('selectRevision', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      selectedRevision: payload.revision,
    });
  });

  useStudioLayoutCommandHandler('setShowAuthDrawer', (payload) => {
    uiStore.setValue({
      ...uiStore.getValue(),
      showAuthDrawer: payload.open,
    });
  });

  return <>{children}</>;
}
