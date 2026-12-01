import type { ActionPayloadMap } from '@context-action/core';
import { createActionContext, createStoreContext } from '@context-action/react';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef } from 'react';
import {
  analyzeHtmlDocument,
  createDefaultSiwcConfig,
  DEFAULT_OPENAI_OAUTH_PROXY_URL,
  INITIAL_STUDIO_HTML,
} from '../business/oauth-html-studio-rules';
import type {
  BffSessionSnapshot,
  CodePaneTab,
  HtmlDocumentDiagnostics,
  HtmlRevisionEntry,
  HtmlStudioToolName,
  OAuthAuthStatus,
  OAuthConnectionMode,
  OAuthIdentityClaims,
  PreviewViewportId,
  RegisteredWebMCPToolView,
  SiwcConfig,
  SiwcPkceTransaction,
  StudioThemeId,
  WebMCPConsoleTab,
  WebMCPTraceEvent,
} from '../business/oauth-html-studio-types';
import {
  createOpenAIOAuthHtmlRuntime,
  type OpenAIOAuthHtmlRuntime,
} from '../runtime/openaiOAuthHtmlRuntime';

export interface StudioBusinessActions extends ActionPayloadMap {
  setConnectionMode: { mode: OAuthConnectionMode };
  setProxyBaseUrl: { baseUrl: string };
  setSelectedModel: { model: string };
  probeOAuthProxy: undefined;
  updateSiwcConfig: Partial<SiwcConfig>;
  startSiwcPkceLogin: undefined;
  completeSiwcCallback: { code: string; state: string };
  setManualBearerToken: { token: string; idToken?: string };
  checkCentralAuthBffSession: undefined;
  startCentralAuthBffLogin: undefined;
  logoutCentralAuthBffSession: undefined;
  disconnectOAuth: undefined;
  generateLiveHtml: { prompt: string };
  stopGeneration: undefined;
  saveManualHtml: { html: string; summary?: string };
  invokeWebMCPTool: {
    toolName: HtmlStudioToolName;
    args: Record<string, unknown>;
    origin?: 'host-console' | 'iframe-bridge';
  };
  toggleWebMCPScope: { mounted: boolean };
  resetStudio: undefined;
}

export interface StudioLayoutActions extends ActionPayloadMap {
  setCodePaneTab: { tab: CodePaneTab };
  setWebMCPConsoleTab: { tab: WebMCPConsoleTab };
  setPreviewViewport: { viewport: PreviewViewportId };
  setManualHtmlDraft: { draft: string | null };
  selectRevision: { revision: number | null };
  setShowAuthDrawer: { open: boolean };
}

export interface AuthStoreState {
  mode: OAuthConnectionMode;
  status: OAuthAuthStatus;
  proxyBaseUrl: string;
  model: string;
  discoveredModels: string[];
  statusMessage: string;
  siwcConfig: SiwcConfig;
  pendingPkce: SiwcPkceTransaction | null;
  lastAuthorizeUrl: string | null;
  bearerAccessToken: string;
  idToken: string;
  claims: OAuthIdentityClaims | null;
  bffSession: BffSessionSnapshot | null;
  error: string | null;
}

export interface DocumentStoreState {
  html: string;
  revision: number;
  revisions: HtmlRevisionEntry[];
  diagnostics: HtmlDocumentDiagnostics;
  themeId: StudioThemeId;
  streaming: boolean;
  streamingPreviewHtml: string | null;
  streamLog: string;
  lastSummary: string | null;
  generationError: string | null;
}

export interface WebMCPStoreState {
  scopeMounted: boolean;
  nativeSupported: boolean;
  registeredTools: RegisteredWebMCPToolView[];
  traces: WebMCPTraceEvent[];
}

export interface StudioUiStoreState {
  codePaneTab: CodePaneTab;
  webmcpConsoleTab: WebMCPConsoleTab;
  previewViewport: PreviewViewportId;
  manualDraft: string | null;
  selectedRevision: number | null;
  showAuthDrawer: boolean;
}

export interface OpenAIOAuthHtmlStudioStores {
  auth: AuthStoreState;
  document: DocumentStoreState;
  webmcp: WebMCPStoreState;
  ui: StudioUiStoreState;
}

const INITIAL_DIAGNOSTICS = analyzeHtmlDocument(INITIAL_STUDIO_HTML, true);

const createInitialRevision = (): HtmlRevisionEntry => ({
  revision: 0,
  source: INITIAL_STUDIO_HTML,
  summary: '초기 WebMCP 연동 HTML 템플릿',
  origin: 'seed',
  timestamp: 0,
});

const INITIAL_AUTH_STATE: AuthStoreState = {
  mode: 'offline-demo',
  status: 'disconnected',
  proxyBaseUrl: DEFAULT_OPENAI_OAUTH_PROXY_URL,
  model: 'gpt-5.4',
  discoveredModels: ['gpt-5.4', 'gpt-5.2', 'gpt-4.1-mini'],
  statusMessage:
    '오프라인 데모 모드로 즉시 체험하거나 openai-oauth / ChatGPT PKCE를 연결할 수 있습니다.',
  siwcConfig: createDefaultSiwcConfig('http://localhost:4000'),
  pendingPkce: null,
  lastAuthorizeUrl: null,
  bearerAccessToken: '',
  idToken: '',
  claims: null,
  bffSession: null,
  error: null,
};

const INITIAL_DOCUMENT_STATE: DocumentStoreState = {
  html: INITIAL_STUDIO_HTML,
  revision: 0,
  revisions: [createInitialRevision()],
  diagnostics: INITIAL_DIAGNOSTICS,
  themeId: 'midnight-neon',
  streaming: false,
  streamingPreviewHtml: null,
  streamLog: '',
  lastSummary: null,
  generationError: null,
};

const INITIAL_WEBMCP_STATE: WebMCPStoreState = {
  scopeMounted: true,
  nativeSupported: false,
  registeredTools: [],
  traces: [],
};

const INITIAL_UI_STATE: StudioUiStoreState = {
  codePaneTab: 'live-source',
  webmcpConsoleTab: 'tools',
  previewViewport: 'desktop',
  manualDraft: null,
  selectedRevision: null,
  showAuthDrawer: false,
};

export const {
  Provider: OpenAIOAuthBusinessActionProvider,
  useActionDispatch: useStudioBusinessAction,
  useActionGuard: useStudioBusinessGuard,
  useActionCommandHandler: useStudioBusinessCommandHandler,
} = createActionContext<StudioBusinessActions>('OpenAIOAuthHtmlStudioBusiness');

export const {
  Provider: OpenAIOAuthLayoutActionProvider,
  useActionDispatch: useStudioLayoutAction,
  useActionCommandHandler: useStudioLayoutCommandHandler,
} = createActionContext<StudioLayoutActions>('OpenAIOAuthHtmlStudioLayout');

export const {
  Provider: OpenAIOAuthStudioStoreProvider,
  useStore: useStudioStore,
} = createStoreContext<OpenAIOAuthHtmlStudioStores>(
  'OpenAIOAuthHtmlStudioStores',
  {
    auth: {
      initialValue: INITIAL_AUTH_STATE,
      strategy: 'reference',
      description: 'OpenAI OAuth proxy and Sign in with ChatGPT PKCE state.',
    },
    document: {
      initialValue: INITIAL_DOCUMENT_STATE,
      strategy: 'reference',
      description: 'Live HTML document source, revisions, and stream buffer.',
    },
    webmcp: {
      initialValue: INITIAL_WEBMCP_STATE,
      strategy: 'reference',
      description:
        'Embedded WebMCP tool registration scope and invocation log.',
    },
    ui: {
      initialValue: INITIAL_UI_STATE,
      strategy: 'shallow',
      description: 'Editor pane tab, console tab, draft text, and drawer UI.',
    },
  }
);

export interface StudioRuntimeController {
  readonly runtime: OpenAIOAuthHtmlRuntime;
  readonly getInitialDocumentState: () => DocumentStoreState;
  readonly getInitialUiState: () => StudioUiStoreState;
}

export function useStudioRuntimeController(): StudioRuntimeController {
  const ref = useRef<StudioRuntimeController | null>(null);
  if (!ref.current) {
    const runtime = createOpenAIOAuthHtmlRuntime();
    ref.current = {
      runtime,
      getInitialDocumentState: () => ({
        ...INITIAL_DOCUMENT_STATE,
        revisions: [createInitialRevision()],
      }),
      getInitialUiState: () => ({ ...INITIAL_UI_STATE }),
    };
  }
  const instance = useMemo(() => ref.current!, []);
  useEffect(() => {
    return () => {
      // Cleanup handled by handler registry signal teardown
    };
  }, [instance]);
  return instance;
}

export function OpenAIOAuthHtmlStudioContextProvider({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <OpenAIOAuthBusinessActionProvider>
      <OpenAIOAuthLayoutActionProvider>
        <OpenAIOAuthStudioStoreProvider>
          {children}
        </OpenAIOAuthStudioStoreProvider>
      </OpenAIOAuthLayoutActionProvider>
    </OpenAIOAuthBusinessActionProvider>
  );
}
