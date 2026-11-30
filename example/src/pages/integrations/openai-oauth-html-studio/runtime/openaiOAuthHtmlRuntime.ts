import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { createAISDKToolScope } from '@context-action/ai-sdk';
import {
  ActionRegister,
  type ActionResultHandler,
  type HandlerConfig,
} from '@context-action/core';
import {
  createActionSchema,
  createToolCallError,
  createToolCallSuccess,
  defineAction,
  type InferActionPayloadMap,
  type ModelToolCall,
  TOOL_CALL_ERROR_CODES,
  type ToolCallContext,
  type ToolCallResult,
  type ToolDefinition,
  type ToolManagementInterface,
  toToolCallRequest,
} from '@context-action/tool-protocol';
import type {
  WebMCPDocument,
  WebMCPRegistrationOptions,
  WebMCPToolDefinition,
} from '@context-action/webmcp';
import { stepCountIs, streamText } from 'ai';
import { z } from 'zod';
import { extractHtmlFromStreamBuffer } from '../business/oauth-html-studio-rules';
import type {
  BffSessionSnapshot,
  HtmlStudioToolName,
  OAuthConnectionMode,
  OAuthIdentityClaims,
  RegisteredWebMCPToolView,
  SiwcConfig,
  SiwcPkceTransaction,
  StudioThemeId,
} from '../business/oauth-html-studio-types';

const PKCE_TX_STORAGE_KEY = 'context-action.siwc.pkce-tx';

export const WEBMCP_IFRAME_CHANNEL = 'ca-webmcp-iframe-bridge';
export const WEBMCP_IFRAME_RESPONSE_CHANNEL = 'ca-webmcp-iframe-bridge-res';

export const htmlStudioToolSchema = createActionSchema({
  'html.getDocument': defineAction(
    {
      name: 'html.getDocument',
      description:
        'Read current live HTML source, theme, and section inventory.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({}),
    },
    z
  ),
  'html.setDocument': defineAction(
    {
      name: 'html.setDocument',
      description:
        'Replace the complete live HTML5 document and update preview.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        html: z.string().min(1),
        summary: z.string().optional(),
      }),
    },
    z
  ),
  'html.upsertSection': defineAction(
    {
      name: 'html.upsertSection',
      description:
        'Insert or update a named <section data-section="..."> block in the HTML page.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        sectionId: z.string().min(1),
        html: z.string().min(1),
        summary: z.string().optional(),
      }),
    },
    z
  ),
  'html.updateStyles': defineAction(
    {
      name: 'html.updateStyles',
      description:
        'Append or update custom CSS rules inside <style id="studio-custom-css">.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
      },
      parameters: z.object({
        css: z.string().min(1),
        summary: z.string().optional(),
      }),
    },
    z
  ),
  'html.setTheme': defineAction(
    {
      name: 'html.setTheme',
      description:
        'Switch the CSS variable color theme of the HTML studio page.',
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        themeId: z.enum([
          'midnight-neon',
          'clean-editorial',
          'warm-saas',
          'terminal-amber',
        ]),
      }),
    },
    z
  ),
  'html.captureSnapshot': defineAction(
    {
      name: 'html.captureSnapshot',
      description: 'Capture a named HTML revision checkpoint for review.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
      },
      parameters: z.object({
        label: z.string().optional(),
      }),
    },
    z
  ),
});

export type HtmlStudioPayloadMap = InferActionPayloadMap<
  typeof htmlStudioToolSchema
>;

export const ALL_HTML_STUDIO_TOOLS = Object.keys(
  htmlStudioToolSchema
) as readonly HtmlStudioToolName[];

const HTML_TOOL_NAME_SET = new Set<string>(ALL_HTML_STUDIO_TOOLS);

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  const b64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomUrlSafeString(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return base64UrlEncode(bytes);
}

export async function generatePkceTransaction(): Promise<SiwcPkceTransaction> {
  const codeVerifier = randomUrlSafeString(48);
  const state = randomUrlSafeString(24);
  const nonce = randomUrlSafeString(24);
  let codeChallenge = codeVerifier;

  if (globalThis.crypto?.subtle?.digest) {
    const encoded = new TextEncoder().encode(codeVerifier);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
    codeChallenge = base64UrlEncode(new Uint8Array(digest));
  }

  return {
    state,
    nonce,
    codeVerifier,
    codeChallenge,
    createdAt: Date.now(),
  };
}

export function savePkceTransaction(tx: SiwcPkceTransaction): void {
  try {
    globalThis.sessionStorage?.setItem(PKCE_TX_STORAGE_KEY, JSON.stringify(tx));
  } catch {
    // Ignore restricted sessionStorage
  }
}

export function loadPkceTransaction(): SiwcPkceTransaction | null {
  try {
    const raw = globalThis.sessionStorage?.getItem(PKCE_TX_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SiwcPkceTransaction>;
    if (
      typeof parsed.state === 'string' &&
      typeof parsed.nonce === 'string' &&
      typeof parsed.codeVerifier === 'string' &&
      typeof parsed.codeChallenge === 'string'
    ) {
      return {
        state: parsed.state,
        nonce: parsed.nonce,
        codeVerifier: parsed.codeVerifier,
        codeChallenge: parsed.codeChallenge,
        createdAt:
          typeof parsed.createdAt === 'number' ? parsed.createdAt : Date.now(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPkceTransaction(): void {
  try {
    globalThis.sessionStorage?.removeItem(PKCE_TX_STORAGE_KEY);
  } catch {
    // Ignore restricted sessionStorage
  }
}

export interface SiwcTokenExchangeResult {
  readonly accessToken: string;
  readonly idToken?: string;
  readonly refreshToken?: string;
  readonly expiresIn?: number;
  readonly tokenType?: string;
  readonly claims?: OAuthIdentityClaims | null;
}

export async function exchangeSiwcCodeForToken(
  config: SiwcConfig,
  code: string,
  codeVerifier: string
): Promise<SiwcTokenExchangeResult> {
  const endpoint =
    config.tokenExchangeProxyUrl.trim() || config.tokenEndpoint.trim();
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: config.clientId.trim(),
    code: code.trim(),
    code_verifier: codeVerifier,
    redirect_uri: config.redirectUri.trim(),
  });
  if (config.resource.trim()) {
    body.set('resource', config.resource.trim());
  }

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: body.toString(),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `SIWC 토큰 교환 실패 (${response.status}): ${text || response.statusText}`
    );
  }

  const json = (await response.json()) as {
    access_token?: string;
    id_token?: string;
    refresh_token?: string;
    expires_in?: number;
    token_type?: string;
  };
  if (!json.access_token && !json.id_token) {
    throw new Error('토큰 응답에 access_token 또는 id_token이 없습니다.');
  }

  return {
    accessToken: json.access_token ?? '',
    ...(json.id_token ? { idToken: json.id_token } : {}),
    ...(json.refresh_token ? { refreshToken: json.refresh_token } : {}),
    ...(typeof json.expires_in === 'number'
      ? { expiresIn: json.expires_in }
      : {}),
    ...(json.token_type ? { tokenType: json.token_type } : {}),
  };
}

export interface ProxyProbeResult {
  readonly reachable: boolean;
  readonly models: readonly string[];
  readonly message: string;
}

export async function probeOpenAIOAuthProxy(
  baseUrl: string,
  signal?: AbortSignal
): Promise<ProxyProbeResult> {
  const normalized = baseUrl.trim().replace(/\/+$/, '');
  if (!normalized) {
    return {
      reachable: false,
      models: [],
      message: '프록시 Base URL을 입력해 주세요.',
    };
  }
  try {
    const response = await fetch(`${normalized}/models`, {
      method: 'GET',
      signal,
    });
    if (!response.ok) {
      return {
        reachable: false,
        models: [],
        message: `openai-oauth 프록시 응답 오류 (${response.status}). 'npx openai-oauth@latest' 실행 여부를 확인하세요.`,
      };
    }
    const data = (await response.json()) as {
      data?: Array<{ id?: string }>;
    };
    const models = Array.isArray(data.data)
      ? data.data
          .map((item) => item?.id)
          .filter((id): id is string => typeof id === 'string' && id.length > 0)
      : [];
    return {
      reachable: true,
      models,
      message:
        models.length > 0
          ? `openai-oauth 프록시 연결됨 (${models.length}개 모델 발견)`
          : 'openai-oauth 프록시 응답 확인됨',
    };
  } catch (error) {
    return {
      reachable: false,
      models: [],
      message:
        error instanceof Error
          ? `연결 실패: ${error.message} (터미널에서 'npx openai-oauth@latest' 실행 필요)`
          : 'openai-oauth 프록시에 연결할 수 없습니다.',
    };
  }
}

export interface EmbeddedRegisteredTool {
  readonly definition: WebMCPToolDefinition;
  readonly view: RegisteredWebMCPToolView;
}

export interface EmbeddedWebMCPHost {
  readonly document: WebMCPDocument;
  readonly getSnapshot: () => readonly EmbeddedRegisteredTool[];
  readonly subscribe: (listener: () => void) => () => void;
  readonly invokeTool: (
    name: string,
    input: Record<string, unknown>
  ) => Promise<unknown>;
}

export function createEmbeddedWebMCPHost(): EmbeddedWebMCPHost {
  let tools: EmbeddedRegisteredTool[] = [];
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const document: WebMCPDocument = {
    modelContext: {
      async registerTool(
        tool: WebMCPToolDefinition,
        options?: WebMCPRegistrationOptions
      ) {
        const entry: EmbeddedRegisteredTool = {
          definition: tool,
          view: {
            name: tool.name,
            ...(tool.title ? { title: tool.title } : {}),
            description: tool.description,
            readOnlyHint: Boolean(tool.annotations?.readOnlyHint),
            exposedTo: options?.exposedTo ?? [],
            registeredAt: new Date().toLocaleTimeString(),
          },
        };
        tools = [
          ...tools.filter((item) => item.definition.name !== tool.name),
          entry,
        ];
        notify();

        if (options?.signal) {
          const onAbort = () => {
            tools = tools.filter((item) => item !== entry);
            notify();
          };
          if (options.signal.aborted) {
            onAbort();
          } else {
            options.signal.addEventListener('abort', onAbort, { once: true });
          }
        }
      },
    },
  };

  return {
    document,
    getSnapshot: () => tools,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    invokeTool: async (name, input) => {
      const target = tools.find((item) => item.definition.name === name);
      if (!target) {
        throw new Error(
          `Embedded WebMCP tool "${name}" is not currently mounted.`
        );
      }
      return target.definition.execute(input);
    },
  };
}

export function buildWebMCPEnabledPreviewDoc(
  html: string,
  revision: number
): string {
  const bridgeScript = `<script data-webmcp-bridge="true" data-revision="${revision}">
(function () {
  var pending = {};
  var seq = 0;
  window.addEventListener('message', function (ev) {
    var msg = ev && ev.data;
    if (!msg || msg.channel !== '${WEBMCP_IFRAME_RESPONSE_CHANNEL}') return;
    var entry = pending[msg.id];
    if (!entry) return;
    delete pending[msg.id];
    if (msg.ok) entry.resolve(msg.result);
    else entry.reject(new Error(msg.error || 'WebMCP call failed'));
  });
  function rpc(kind, name, args) {
    return new Promise(function (resolve, reject) {
      var id = 'wmc-' + (++seq) + '-' + Date.now();
      pending[id] = { resolve: resolve, reject: reject };
      window.parent.postMessage({
        channel: '${WEBMCP_IFRAME_CHANNEL}',
        id: id,
        kind: kind,
        name: name,
        args: args || {}
      }, '*');
      setTimeout(function () {
        if (pending[id]) {
          delete pending[id];
          reject(new Error('WebMCP bridge timeout'));
        }
      }, 6000);
    });
  }
  window.webmcp = {
    listTools: function () { return rpc('list', '', {}); },
    callTool: function (name, args) { return rpc('call', name, args); }
  };
})();
</script>`;

  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `  ${bridgeScript}\n</head>`);
  }
  if (/<\/body>/i.test(html)) {
    return html.replace(/<\/body>/i, `  ${bridgeScript}\n</body>`);
  }
  return `${bridgeScript}\n${html}`;
}

export interface StudioToolCallObserver {
  readonly onToolSettled?: (event: {
    readonly toolCallId: string;
    readonly toolName: HtmlStudioToolName;
    readonly origin: 'ai-agent' | 'host-console' | 'iframe-bridge';
    readonly args: Record<string, unknown>;
    readonly result: ToolCallResult;
    readonly durationMs: number;
  }) => void;
}

export interface OpenAIOAuthHtmlRuntime {
  readonly embeddedHost: EmbeddedWebMCPHost;
  readonly registerHandler: <K extends HtmlStudioToolName>(
    toolName: K,
    handler: (payload: HtmlStudioPayloadMap[K]) => unknown
  ) => () => void;
  readonly asToolManager: (
    observer?: StudioToolCallObserver
  ) => ToolManagementInterface<ToolDefinition>;
}

export function createOpenAIOAuthHtmlRuntime(): OpenAIOAuthHtmlRuntime {
  const actionRegister = new ActionRegister<HtmlStudioPayloadMap>({
    name: 'OpenAIOAuthHtmlStudioPipeline',
  });
  const embeddedHost = createEmbeddedWebMCPHost();
  const definitions = Object.values(htmlStudioToolSchema).map((action) =>
    action.toMCP()
  );

  const executeCall = async (
    call: ModelToolCall,
    options?: {
      readonly context?: ToolCallContext;
      readonly signal?: AbortSignal;
    },
    observer?: StudioToolCallObserver
  ): Promise<ToolCallResult> => {
    const request = toToolCallRequest(call);
    const toolName = request.params.name as HtmlStudioToolName;
    const tool = htmlStudioToolSchema[toolName];
    const callId =
      request.id !== undefined
        ? String(request.id)
        : `studio-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const startedMs = performance.now();

    const originHeader = options?.context?.metadata?.origin;
    const resolvedOrigin: 'ai-agent' | 'host-console' | 'iframe-bridge' =
      originHeader === 'iframe-bridge'
        ? 'iframe-bridge'
        : options?.context?.source === 'local'
          ? 'host-console'
          : 'ai-agent';

    const finish = (result: ToolCallResult) => {
      const durationMs = Math.max(0, Math.round(performance.now() - startedMs));
      observer?.onToolSettled?.({
        toolCallId: callId,
        toolName,
        origin: resolvedOrigin,
        args: (request.params.arguments ?? {}) as Record<string, unknown>,
        result,
        durationMs,
      });
      return result;
    };

    if (!tool) {
      return finish(
        createToolCallError(`Tool "${request.params.name}" not found.`, {
          code: TOOL_CALL_ERROR_CODES.NOT_FOUND,
          toolCallId: callId,
        })
      );
    }

    if (options?.signal?.aborted) {
      return finish(
        createToolCallError('Tool call aborted.', {
          code: TOOL_CALL_ERROR_CODES.CANCELLED,
          retryable: true,
          toolCallId: callId,
        })
      );
    }

    const parsed = tool.safeParse(request.params.arguments ?? {});
    if (!parsed.success) {
      return finish(
        createToolCallError(
          `Validation failed for "${toolName}": ${parsed.error.message}`,
          {
            code: TOOL_CALL_ERROR_CODES.VALIDATION_FAILED,
            toolCallId: callId,
          }
        )
      );
    }

    try {
      const execution = await actionRegister.dispatchWithResult(
        toolName,
        parsed.data as HtmlStudioPayloadMap[typeof toolName]
      );
      if (!execution.success) {
        return finish(
          createToolCallError(
            execution.abortReason ??
              execution.errors[0]?.error.message ??
              `Tool "${toolName}" failed`,
            {
              code: TOOL_CALL_ERROR_CODES.EXECUTION_FAILED,
              toolCallId: callId,
            }
          )
        );
      }

      const output =
        execution.result ??
        (execution.successResults.length <= 1
          ? execution.successResults[0]
          : execution.successResults);
      return finish(createToolCallSuccess(output, { toolCallId: callId }));
    } catch (error) {
      return finish(
        createToolCallError(
          error instanceof Error ? error.message : String(error),
          {
            code: TOOL_CALL_ERROR_CODES.EXECUTION_FAILED,
            toolCallId: callId,
          }
        )
      );
    }
  };

  return {
    embeddedHost,
    registerHandler: (toolName, handler) => {
      type ToolName = typeof toolName;
      const resultRegister = actionRegister as unknown as {
        registerResult: (
          action: ToolName,
          fn: ActionResultHandler<HtmlStudioPayloadMap[ToolName], unknown>,
          config?: HandlerConfig<HtmlStudioPayloadMap[ToolName]>
        ) => () => void;
      };
      return resultRegister.registerResult(
        toolName,
        (payload, controller) => {
          const result = handler(payload);
          controller.setResult(result);
          return result;
        },
        { blocking: true }
      );
    },
    asToolManager: (observer) => ({
      listTools: () => ({ tools: definitions }),
      getToolDefinition: (name) =>
        htmlStudioToolSchema[name as HtmlStudioToolName]?.toMCP(),
      hasTool: (name) => HTML_TOOL_NAME_SET.has(name),
      callTool: (request, callOptions) =>
        executeCall(
          {
            id: request.id,
            name: request.params.name,
            arguments: request.params.arguments,
          },
          callOptions,
          observer
        ),
      executeModelToolCall: (call, callOptions) =>
        executeCall(call, callOptions, observer),
    }),
  };
}

export async function fetchCentralAuthBffSession(
  bffBaseUrl: string
): Promise<BffSessionSnapshot> {
  const base = bffBaseUrl.trim().replace(/\/+$/, '');
  const res = await fetch(`${base}/api/siwc/session`, {
    method: 'GET',
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error(`Central Auth BFF 세션 조회 실패 (${res.status})`);
  }
  const data = (await res.json()) as {
    authenticated?: boolean;
    user?: {
      userKey?: string;
      email?: string;
      name?: string;
      plan?: string;
    };
    quota?: {
      used: number;
      limit: number;
      remaining: number;
      resetAt?: string;
    };
  };
  return {
    authenticated: Boolean(data.authenticated),
    ...(data.user?.userKey ? { userKey: data.user.userKey } : {}),
    ...(data.user?.email ? { email: data.user.email } : {}),
    ...(data.user?.name ? { name: data.user.name } : {}),
    ...(data.user?.plan ? { plan: data.user.plan } : {}),
    ...(data.quota ? { quota: data.quota } : {}),
  };
}

export async function requestCentralAuthBffAuthorize(
  bffBaseUrl: string
): Promise<{
  readonly authorizeUrl: string;
  readonly state: string;
  readonly codeChallenge: string;
  readonly redirectUri: string;
}> {
  const base = bffBaseUrl.trim().replace(/\/+$/, '');
  const res = await fetch(`${base}/api/siwc/authorize`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `Central Auth BFF PKCE 시작 실패 (${res.status}): ${text || res.statusText}`
    );
  }
  return (await res.json()) as {
    authorizeUrl: string;
    state: string;
    codeChallenge: string;
    redirectUri: string;
  };
}

export async function logoutCentralAuthBff(bffBaseUrl: string): Promise<void> {
  const base = bffBaseUrl.trim().replace(/\/+$/, '');
  await fetch(`${base}/api/siwc/logout`, {
    method: 'POST',
    credentials: 'include',
  });
}

export interface HtmlStreamRunnerRequest {
  readonly mode: OAuthConnectionMode;
  readonly prompt: string;
  readonly model: string;
  readonly proxyBaseUrl: string;
  readonly bearerAccessToken: string;
  readonly responsesApiUrl: string;
  readonly bffBaseUrl?: string;
  readonly bffAuthenticated?: boolean;
  readonly currentHtml: string;
  readonly toolManager: ToolManagementInterface<ToolDefinition>;
  readonly signal: AbortSignal;
  readonly sessionId: string;
  readonly onTextDelta: (delta: string, accumulated: string) => void;
  readonly onHtmlPreviewCandidate: (html: string) => void;
}

export interface HtmlStreamRunnerResponse {
  readonly summaryText: string;
  readonly toolCallCount: number;
}

export type HtmlStreamRunner = (
  request: HtmlStreamRunnerRequest
) => Promise<HtmlStreamRunnerResponse>;

function waitDelay(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const timer = globalThis.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve(!signal.aborted);
    }, ms);
    const onAbort = () => {
      globalThis.clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function selectOfflineThemeFromPrompt(prompt: string): StudioThemeId {
  if (/editorial|clean|라이트|light|포트폴리오/i.test(prompt)) {
    return 'clean-editorial';
  }
  if (/warm|amber|saas|가격|pricing/i.test(prompt)) {
    return 'warm-saas';
  }
  if (/terminal|터미널|emerald|telemetry/i.test(prompt)) {
    return 'terminal-amber';
  }
  return 'midnight-neon';
}

async function runOfflineLiveDemoStream(
  req: HtmlStreamRunnerRequest
): Promise<HtmlStreamRunnerResponse> {
  const chosenTheme = selectOfflineThemeFromPrompt(req.prompt);
  let accumulated = '';
  const pushDelta = (text: string) => {
    accumulated += text;
    req.onTextDelta(text, accumulated);
  };

  pushDelta(`🤖 요청 분석: "${req.prompt}"\n`);
  await waitDelay(60, req.signal);
  if (req.signal.aborted) return { summaryText: accumulated, toolCallCount: 0 };

  // Step 1: Switch theme via embedded WebMCP tool
  await req.toolManager.executeModelToolCall(
    {
      id: `offline-theme-${Date.now()}`,
      name: 'html.setTheme',
      arguments: { themeId: chosenTheme },
    },
    { signal: req.signal, context: { source: 'model', mode: 'agent' } }
  );
  pushDelta(`→ WebMCP html.setTheme('${chosenTheme}') 호출 완료\n`);

  // Step 2: Stream progressive HTML section synthesis
  const sectionBody = `<p class="eyebrow">REAL-TIME STREAMED SECTION</p>
  <h2 style="margin:0 0 8px;font-size:20px;">요청 기반 실시간 HTML 빌드</h2>
  <p class="lead" style="margin-bottom:14px;">${req.prompt.replace(/</g, '&lt;')}</p>
  <div class="grid-2">
    <div class="feature-box">
      <h3>Live Token Stream</h3>
      <p>OpenAI OAuth 스트림 응답과 WebMCP DOM 패치가 동기화되었습니다.</p>
    </div>
    <div class="feature-box">
      <h3>Interactive Control</h3>
      <p><button type="button" class="studio-btn primary" onclick="window.webmcp && window.webmcp.callTool('html.captureSnapshot', { label: 'Preview Action' })">스냅샷 저장 테스트</button></p>
    </div>
  </div>`;

  const lines = sectionBody.split('\n');
  let streamedSnippet = '';
  for (const line of lines) {
    if (req.signal.aborted) break;
    streamedSnippet += `${line}\n`;
    pushDelta(`${line}\n`);
    const previewMerged = req.currentHtml.includes('</main>')
      ? req.currentHtml.replace(
          /<\/main>/i,
          `  <section class="card" data-section="live-output">\n${streamedSnippet}</section>\n  </main>`
        )
      : req.currentHtml;
    req.onHtmlPreviewCandidate(previewMerged);
    await waitDelay(35, req.signal);
  }
  if (req.signal.aborted) return { summaryText: accumulated, toolCallCount: 1 };

  // Step 3: Commit structured HTML section + CSS enhancement + snapshot via WebMCP tools
  await req.toolManager.executeModelToolCall(
    {
      id: `offline-section-${Date.now()}`,
      name: 'html.upsertSection',
      arguments: {
        sectionId: 'live-output',
        html: sectionBody,
        summary: '실시간 프롬프트 결과 섹션 추가',
      },
    },
    { signal: req.signal, context: { source: 'model', mode: 'agent' } }
  );
  await req.toolManager.executeModelToolCall(
    {
      id: `offline-css-${Date.now()}`,
      name: 'html.updateStyles',
      arguments: {
        css: `[data-section="live-output"] { border-color: var(--accent); box-shadow: 0 10px 28px rgba(34, 211, 238, 0.14); }`,
        summary: 'live-output 강조 보더 스타일 반영',
      },
    },
    { signal: req.signal, context: { source: 'model', mode: 'agent' } }
  );
  await req.toolManager.executeModelToolCall(
    {
      id: `offline-snap-${Date.now()}`,
      name: 'html.captureSnapshot',
      arguments: { label: 'Live Demo Complete' },
    },
    { signal: req.signal, context: { source: 'model', mode: 'agent' } }
  );

  pushDelta('✓ 실시간 HTML 작성 및 WebMCP 스냅샷 기록을 완료했습니다.\n');
  return {
    summaryText: `오프라인 라이브 데모 스트리밍 + WebMCP 도구 4회 실행 완료 (${chosenTheme})`,
    toolCallCount: 4,
  };
}

export const runOpenAIOAuthHtmlStream: HtmlStreamRunner = async (req) => {
  if (req.mode === 'offline-demo') {
    return runOfflineLiveDemoStream(req);
  }

  const useBffSession =
    req.mode === 'siwc-pkce' &&
    Boolean(req.bffAuthenticated) &&
    Boolean(req.bffBaseUrl);

  const baseUrl =
    req.mode === 'openai-oauth-proxy'
      ? req.proxyBaseUrl.trim() || '/openai-oauth-api/v1'
      : useBffSession
        ? `${req.bffBaseUrl!.trim().replace(/\/+$/, '')}/api/siwc/v1`
        : 'https://api.openai.com/v1';

  const apiKey =
    req.mode === 'openai-oauth-proxy'
      ? 'openai-oauth-local-session'
      : useBffSession
        ? 'bff-httponly-session'
        : req.bearerAccessToken.trim();

  if (req.mode === 'siwc-pkce' && !apiKey) {
    throw new Error(
      'SIWC 세션 또는 Bearer Access Token이 없습니다. Central Auth BFF 로그인 또는 토큰 입력 후 실행해 주세요.'
    );
  }

  const provider = createOpenAICompatible({
    name:
      req.mode === 'openai-oauth-proxy'
        ? 'openai-oauth'
        : useBffSession
          ? 'central-auth-siwc-bff'
          : 'openai-siwc',
    apiKey,
    baseURL: baseUrl,
    ...(useBffSession
      ? {
          fetch: (input, init) =>
            fetch(input, { ...init, credentials: 'include' }),
        }
      : {}),
  });

  const scope = createAISDKToolScope(req.toolManager, {
    sessionId: req.sessionId,
    toolNames: ALL_HTML_STUDIO_TOOLS,
  });

  const model = provider.chatModel(req.model);

  const systemPrompt = [
    'You are a real-time HTML Web Studio architect with embedded WebMCP tools.',
    'Use the provided tools (`html.setDocument`, `html.upsertSection`, `html.updateStyles`, `html.setTheme`, `html.captureSnapshot`) to build and refine responsive HTML5 pages.',
    'Keep `window.webmcp.callTool(...)` interactive hooks working inside buttons when appropriate.',
    'You can also stream a ```html ... ``` code block if rewriting large portions, then summarize briefly in Korean.',
    '',
    'Current HTML document:',
    req.currentHtml,
  ].join('\n');

  const result = streamText({
    model,
    system: systemPrompt,
    prompt: req.prompt,
    tools: scope.tools,
    activeTools: scope.activeTools,
    maxOutputTokens: 4096,
    stopWhen: stepCountIs(8),
    abortSignal: req.signal,
  });

  let accumulated = '';
  for await (const delta of result.textStream) {
    accumulated += delta;
    req.onTextDelta(delta, accumulated);
    const candidate = extractHtmlFromStreamBuffer(accumulated);
    if (candidate) {
      req.onHtmlPreviewCandidate(candidate);
    }
  }

  const steps = await result.steps;
  const toolCallCount = steps.reduce(
    (sum, step) => sum + step.toolCalls.length,
    0
  );

  const finalCandidate = extractHtmlFromStreamBuffer(accumulated);
  if (finalCandidate && toolCallCount === 0) {
    await req.toolManager.executeModelToolCall(
      {
        id: `stream-commit-${Date.now()}`,
        name: 'html.setDocument',
        arguments: {
          html: finalCandidate,
          summary: '스트리밍 HTML 응답 반영',
        },
      },
      { signal: req.signal, context: { source: 'model', mode: 'agent' } }
    );
  }

  return {
    summaryText: accumulated.trim() || '실시간 HTML 생성이 완료되었습니다.',
    toolCallCount,
  };
};
