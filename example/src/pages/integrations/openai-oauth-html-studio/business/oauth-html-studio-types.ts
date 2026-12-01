export type OAuthConnectionMode =
  | 'openai-oauth-proxy'
  | 'siwc-pkce'
  | 'offline-demo';

export type OAuthAuthStatus =
  | 'disconnected'
  | 'checking'
  | 'connected'
  | 'authorizing'
  | 'error';

export type StudioThemeId =
  | 'midnight-neon'
  | 'clean-editorial'
  | 'warm-saas'
  | 'terminal-amber';

export type PreviewViewportId = 'desktop' | 'tablet' | 'mobile';

export type CodePaneTab = 'live-source' | 'direct-edit' | 'stream-log';

export type WebMCPConsoleTab = 'tools' | 'trace' | 'oauth';

export type HtmlStudioToolName =
  | 'html.getDocument'
  | 'html.setDocument'
  | 'html.upsertSection'
  | 'html.updateStyles'
  | 'html.setTheme'
  | 'html.captureSnapshot';

export interface SiwcConfig {
  readonly bffBaseUrl: string;
  readonly clientId: string;
  readonly redirectUri: string;
  readonly scopes: string;
  readonly resource: string;
  readonly authorizationEndpoint: string;
  readonly tokenEndpoint: string;
  readonly tokenExchangeProxyUrl: string;
  readonly responsesApiUrl: string;
}

export interface BffQuotaSnapshot {
  readonly used: number;
  readonly limit: number;
  readonly remaining: number;
  readonly resetAt?: string;
}

export interface BffSessionSnapshot {
  readonly authenticated: boolean;
  readonly userKey?: string;
  readonly email?: string;
  readonly name?: string;
  readonly plan?: string;
  readonly quota?: BffQuotaSnapshot;
}

export interface SiwcPkceTransaction {
  readonly state: string;
  readonly nonce: string;
  readonly codeVerifier: string;
  readonly codeChallenge: string;
  readonly createdAt: number;
}

export interface OAuthIdentityClaims {
  readonly sub?: string;
  readonly email?: string;
  readonly name?: string;
  readonly iss?: string;
  readonly aud?: string;
  readonly exp?: number;
  readonly plan?: string;
}

export type HtmlRevisionOrigin =
  | 'seed'
  | 'ai-stream'
  | 'webmcp-host'
  | 'webmcp-iframe'
  | 'manual';

export interface HtmlRevisionEntry {
  readonly revision: number;
  readonly source: string;
  readonly summary: string;
  readonly origin: HtmlRevisionOrigin;
  readonly timestamp: number;
}

export type WebMCPTraceOrigin = 'ai-agent' | 'host-console' | 'iframe-bridge';

export interface WebMCPTraceEvent {
  readonly id: string;
  readonly toolCallId: string;
  readonly toolName: HtmlStudioToolName;
  readonly origin: WebMCPTraceOrigin;
  readonly status: 'ok' | 'error';
  readonly durationMs: number;
  readonly summary: string;
  readonly argsPreview: string;
  readonly resultPreview: string;
  readonly timestamp: number;
}

export interface HtmlDocumentDiagnostics {
  readonly hasDoctype: boolean;
  readonly hasTitle: boolean;
  readonly hasH1: boolean;
  readonly sectionIds: readonly string[];
  readonly byteLength: number;
  readonly lineCount: number;
  readonly webmcpBridgeActive: boolean;
}

export interface RegisteredWebMCPToolView {
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly readOnlyHint: boolean;
  readonly exposedTo: readonly string[];
  readonly registeredAt: string;
}

export interface StudioThemePreset {
  readonly id: StudioThemeId;
  readonly label: string;
  readonly bg: string;
  readonly surface: string;
  readonly text: string;
  readonly muted: string;
  readonly accent: string;
  readonly border: string;
}

export interface StudioPromptPreset {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
}
