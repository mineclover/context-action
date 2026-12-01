import type {
  HtmlDocumentDiagnostics,
  OAuthIdentityClaims,
  SiwcConfig,
  SiwcPkceTransaction,
  StudioPromptPreset,
  StudioThemeId,
  StudioThemePreset,
} from './oauth-html-studio-types';

export const SIWC_OFFICIAL_ENDPOINTS = {
  issuer: 'https://auth.openai.com',
  discoveryUrl: 'https://auth.openai.com/.well-known/openid-configuration',
  authorizationEndpoint: 'https://auth.openai.com/api/accounts/authorize',
  tokenEndpoint: 'https://auth.openai.com/api/accounts/oauth/token',
  jwksUri: 'https://auth.openai.com/.well-known/jwks.json',
  responsesApiUrl: 'https://api.openai.com/v1/responses',
} as const;

export const DEFAULT_OPENAI_OAUTH_PROXY_URL = '/openai-oauth-api/v1';
export const DIRECT_OPENAI_OAUTH_PROXY_URL = 'http://127.0.0.1:10531/v1';
export const DEFAULT_SIWC_SCOPES =
  'openid profile email offline_access chatgpt.tokens.use.direct';

export const STUDIO_MODEL_OPTIONS: readonly string[] = [
  'gpt-5.4',
  'gpt-5.2',
  'gpt-4.1-mini',
];

export const STUDIO_THEME_PRESETS: Readonly<
  Record<StudioThemeId, StudioThemePreset>
> = {
  'midnight-neon': {
    id: 'midnight-neon',
    label: 'Midnight Neon',
    bg: '#070b14',
    surface: '#0f172a',
    text: '#f1f5f9',
    muted: '#94a3b8',
    accent: '#22d3ee',
    border: 'rgba(56, 189, 248, 0.28)',
  },
  'clean-editorial': {
    id: 'clean-editorial',
    label: 'Clean Editorial',
    bg: '#f8fafc',
    surface: '#ffffff',
    text: '#0f172a',
    muted: '#475569',
    accent: '#2563eb',
    border: 'rgba(15, 23, 42, 0.14)',
  },
  'warm-saas': {
    id: 'warm-saas',
    label: 'Warm SaaS',
    bg: '#1c1917',
    surface: '#292524',
    text: '#fafaf9',
    muted: '#d6d3d1',
    accent: '#f59e0b',
    border: 'rgba(245, 158, 11, 0.32)',
  },
  'terminal-amber': {
    id: 'terminal-amber',
    label: 'Terminal Amber',
    bg: '#050806',
    surface: '#0c1510',
    text: '#ecfdf5',
    muted: '#86efac',
    accent: '#10b981',
    border: 'rgba(16, 185, 129, 0.34)',
  },
};

export const STUDIO_PROMPT_PRESETS: readonly StudioPromptPreset[] = [
  {
    id: 'saas-launch',
    label: 'SaaS 랜딩 실시간 생성',
    prompt:
      'hero 섹션과 가격 요금표(pricing), WebMCP 실시간 테마 스위처를 갖춘 모던 AI 개발툴 랜딩 페이지를 HTML로 작성해줘.',
  },
  {
    id: 'webmcp-dashboard',
    label: 'WebMCP 컨트롤 대시보드',
    prompt:
      '브라우저 에이전트가 window.webmcp.callTool로 상태를 바꿀 수 있는 텔레메트리 카드와 액션 로그 UI 섹션을 실시간 추가해줘.',
  },
  {
    id: 'editorial-portfolio',
    label: '라이트 에디토리얼 포트폴리오',
    prompt:
      'clean-editorial 테마로 전환하고 타이포그래피 중심의 프로덕트 디자이너 케이스 스터디 HTML 페이지로 재구성해줘.',
  },
];

export const INITIAL_STUDIO_HTML = `<!doctype html>
<html lang="ko" data-theme="midnight-neon">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>PulseCanvas · WebMCP HTML Studio</title>
  <style id="studio-theme-vars">
    :root {
      --bg: #070b14;
      --surface: #0f172a;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #22d3ee;
      --border: rgba(56, 189, 248, 0.28);
    }
  </style>
  <style id="studio-base-css">
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.6;
      padding: 28px;
    }
    .canvas-wrap {
      max-width: 860px;
      margin: 0 auto;
      display: grid;
      gap: 20px;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 22px 24px;
    }
    .eyebrow {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: var(--accent);
      margin: 0 0 8px;
    }
    h1 {
      font-size: 28px;
      line-height: 1.2;
      margin: 0 0 10px;
    }
    p.lead {
      color: var(--muted);
      margin: 0 0 18px;
      font-size: 14px;
    }
    .btn-row {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    button.studio-btn {
      cursor: pointer;
      border: 1px solid var(--border);
      background: rgba(34, 211, 238, 0.12);
      color: var(--text);
      border-radius: 10px;
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 600;
    }
    button.studio-btn.primary {
      background: var(--accent);
      color: #08101c;
      border-color: transparent;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 14px;
    }
    .feature-box {
      padding: 16px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: rgba(148, 163, 184, 0.05);
    }
    .feature-box h3 {
      margin: 0 0 6px;
      font-size: 15px;
    }
    .feature-box p {
      margin: 0;
      font-size: 13px;
      color: var(--muted);
    }
  </style>
  <style id="studio-custom-css"></style>
</head>
<body>
  <main class="canvas-wrap">
    <section class="card" data-section="hero">
      <p class="eyebrow">OPENAI OAUTH × WEBMCP LIVE STUDIO</p>
      <h1>브라우저 안에서 실시간으로 작성되는 HTML 스튜디오</h1>
      <p class="lead">
        Sign in with ChatGPT (PKCE), EvanZhouDev/openai-oauth 로컬 프록시, 그리고 페이지 내부에 마운트된 WebMCP 도구 브릿지가 하나의 파이프라인으로 연결됩니다.
      </p>
      <div class="btn-row">
        <button type="button" class="studio-btn primary" onclick="window.webmcp && window.webmcp.callTool('html.setTheme', { themeId: 'clean-editorial' })">
          WebMCP: 라이트 테마 전환
        </button>
        <button type="button" class="studio-btn" onclick="window.webmcp && window.webmcp.callTool('html.setTheme', { themeId: 'terminal-amber' })">
          WebMCP: 터미널 테마 전환
        </button>
        <button type="button" class="studio-btn" onclick="window.webmcp && window.webmcp.callTool('html.captureSnapshot', {})">
          WebMCP: 스냅샷 캡처
        </button>
      </div>
    </section>

    <section class="card" data-section="features">
      <p class="eyebrow">EMBEDDED CAPABILITIES</p>
      <div class="grid-2">
        <div class="feature-box">
          <h3>OpenAI OAuth 연결</h3>
          <p>SIWC Authorization Code + PKCE(S256) 및 openai-oauth 로컬 프록시 지원</p>
        </div>
        <div class="feature-box">
          <h3>내장형 WebMCP</h3>
          <p>document.modelContext 스코프 및 샌드박스 iframe postMessage 도구 호출 지원</p>
        </div>
      </div>
    </section>
  </main>
</body>
</html>
`;

export function createDefaultSiwcConfig(
  origin = 'http://localhost:4000'
): SiwcConfig {
  return {
    bffBaseUrl: '/central-auth-siwc',
    clientId: 'oaiapp_context_action_demo',
    redirectUri: `${origin}/integrations/openai-oauth-html-studio`,
    scopes: DEFAULT_SIWC_SCOPES,
    resource: 'https://api.openai.com/v1',
    authorizationEndpoint: SIWC_OFFICIAL_ENDPOINTS.authorizationEndpoint,
    tokenEndpoint: SIWC_OFFICIAL_ENDPOINTS.tokenEndpoint,
    tokenExchangeProxyUrl: '',
    responsesApiUrl: SIWC_OFFICIAL_ENDPOINTS.responsesApiUrl,
  };
}

export function buildSiwcAuthorizeUrl(
  config: SiwcConfig,
  tx: SiwcPkceTransaction
): string {
  const endpoint =
    config.authorizationEndpoint.trim() ||
    SIWC_OFFICIAL_ENDPOINTS.authorizationEndpoint;
  const url = new URL(endpoint);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', config.clientId.trim());
  url.searchParams.set('redirect_uri', config.redirectUri.trim());
  url.searchParams.set('scope', config.scopes.trim() || 'openid profile email');
  url.searchParams.set('state', tx.state);
  url.searchParams.set('nonce', tx.nonce);
  url.searchParams.set('code_challenge', tx.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  if (config.resource.trim()) {
    url.searchParams.set('resource', config.resource.trim());
  }
  return url.toString();
}

export function decodeJwtPayloadUnsafe(
  jwt: string
): OAuthIdentityClaims | null {
  const parts = jwt.trim().split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=');
    const json =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const parsed = JSON.parse(json) as Record<string, unknown>;
    return {
      ...(typeof parsed.sub === 'string' ? { sub: parsed.sub } : {}),
      ...(typeof parsed.email === 'string' ? { email: parsed.email } : {}),
      ...(typeof parsed.name === 'string' ? { name: parsed.name } : {}),
      ...(typeof parsed.iss === 'string' ? { iss: parsed.iss } : {}),
      ...(typeof parsed.aud === 'string' ? { aud: parsed.aud } : {}),
      ...(typeof parsed.exp === 'number' ? { exp: parsed.exp } : {}),
      ...(typeof parsed.plan === 'string' ? { plan: parsed.plan } : {}),
    };
  } catch {
    return null;
  }
}

export function applyStudioThemeToHtml(
  html: string,
  themeId: StudioThemeId
): string {
  const theme = STUDIO_THEME_PRESETS[themeId];
  const cssBlock = `<style id="studio-theme-vars">
    :root {
      --bg: ${theme.bg};
      --surface: ${theme.surface};
      --text: ${theme.text};
      --muted: ${theme.muted};
      --accent: ${theme.accent};
      --border: ${theme.border};
    }
  </style>`;

  let nextHtml = html;
  if (/data-theme="[^"]*"/i.test(nextHtml)) {
    nextHtml = nextHtml.replace(
      /data-theme="[^"]*"/i,
      `data-theme="${themeId}"`
    );
  } else if (/<html\b/i.test(nextHtml)) {
    nextHtml = nextHtml.replace(/<html\b/i, `<html data-theme="${themeId}"`);
  }

  const themeTagRegex =
    /<style\s+id=["']studio-theme-vars["'][^>]*>[\s\S]*?<\/style>/i;
  if (themeTagRegex.test(nextHtml)) {
    return nextHtml.replace(themeTagRegex, cssBlock);
  }
  if (/<\/head>/i.test(nextHtml)) {
    return nextHtml.replace(/<\/head>/i, `  ${cssBlock}\n</head>`);
  }
  return `${cssBlock}\n${nextHtml}`;
}

export function upsertHtmlSection(
  html: string,
  sectionId: string,
  sectionHtml: string
): { readonly html: string; readonly mode: 'updated' | 'inserted' } {
  const cleanId = sectionId.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  const wrapped = sectionHtml.includes(`data-section="${cleanId}"`)
    ? sectionHtml.trim()
    : `<section class="card" data-section="${cleanId}">\n${sectionHtml.trim()}\n</section>`;

  const escapedId = cleanId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const sectionPattern = new RegExp(
    `<section\\b[^>]*data-section=["']${escapedId}["'][^>]*>[\\s\\S]*?<\\/section>`,
    'i'
  );
  if (sectionPattern.test(html)) {
    return {
      html: html.replace(sectionPattern, wrapped),
      mode: 'updated',
    };
  }

  if (/<\/main>/i.test(html)) {
    return {
      html: html.replace(/<\/main>/i, `  ${wrapped}\n  </main>`),
      mode: 'inserted',
    };
  }
  if (/<\/body>/i.test(html)) {
    return {
      html: html.replace(/<\/body>/i, `  ${wrapped}\n</body>`),
      mode: 'inserted',
    };
  }
  return {
    html: `${html}\n${wrapped}`,
    mode: 'inserted',
  };
}

export function appendStudioCss(html: string, css: string): string {
  const customTagRegex =
    /(<style\s+id=["']studio-custom-css["'][^>]*>)([\s\S]*?)(<\/style>)/i;
  if (customTagRegex.test(html)) {
    return html.replace(customTagRegex, (_m, open, existing, close) => {
      const merged = [existing.trim(), css.trim()].filter(Boolean).join('\n\n');
      return `${open}\n${merged}\n  ${close}`;
    });
  }
  const styleBlock = `<style id="studio-custom-css">\n${css.trim()}\n  </style>`;
  if (/<\/head>/i.test(html)) {
    return html.replace(/<\/head>/i, `  ${styleBlock}\n</head>`);
  }
  return `${styleBlock}\n${html}`;
}

export function extractHtmlFromStreamBuffer(buffer: string): string | null {
  const fencedComplete = buffer.match(/```html\s*([\s\S]*?)```/i);
  if (fencedComplete?.[1]?.trim()) {
    return fencedComplete[1].trim();
  }
  const fencedOpen = buffer.match(/```html\s*([\s\S]+)$/i);
  if (fencedOpen?.[1]?.trim()) {
    const partial = fencedOpen[1].trim();
    return /<\/html>/i.test(partial) ? partial : `${partial}\n</body></html>`;
  }
  const docStartIdx = buffer.search(/<!doctype\s+html|<html\b/i);
  if (docStartIdx >= 0) {
    const partial = buffer.slice(docStartIdx).trim();
    return /<\/html>/i.test(partial) ? partial : `${partial}\n</body></html>`;
  }
  return null;
}

export function analyzeHtmlDocument(
  html: string,
  webmcpBridgeActive = true
): HtmlDocumentDiagnostics {
  const sectionIds: string[] = [];
  const regex = /data-section=["']([a-zA-Z0-9_-]+)["']/g;
  for (const match of html.matchAll(regex)) {
    if (match[1] && !sectionIds.includes(match[1])) {
      sectionIds.push(match[1]);
    }
  }
  return {
    hasDoctype: /<!doctype\s+html/i.test(html),
    hasTitle: /<title>[\s\S]+?<\/title>/i.test(html),
    hasH1: /<h1\b[\s\S]*?<\/h1>/i.test(html),
    sectionIds,
    byteLength: html.length,
    lineCount: html.length === 0 ? 0 : html.split('\n').length,
    webmcpBridgeActive,
  };
}
