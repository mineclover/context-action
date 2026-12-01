import { createWebMCPToolScope } from '@context-action/webmcp';
import { describe, expect, it } from 'vitest';
import {
  analyzeHtmlDocument,
  applyStudioThemeToHtml,
  buildSiwcAuthorizeUrl,
  createDefaultSiwcConfig,
  decodeJwtPayloadUnsafe,
  extractHtmlFromStreamBuffer,
  INITIAL_STUDIO_HTML,
  upsertHtmlSection,
} from './business/oauth-html-studio-rules';
import {
  ALL_HTML_STUDIO_TOOLS,
  buildWebMCPEnabledPreviewDoc,
  createOpenAIOAuthHtmlRuntime,
  generatePkceTransaction,
} from './runtime/openaiOAuthHtmlRuntime';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(payload)}.signature`;
}

describe('openai-oauth-html-studio pure rules & runtime (T1)', () => {
  it('generates PKCE S256 transaction and builds compliant SIWC authorize URL', async () => {
    const tx = await generatePkceTransaction();
    expect(tx.codeVerifier.length).toBeGreaterThan(20);
    expect(tx.codeChallenge.length).toBeGreaterThan(20);
    expect(tx.state.length).toBeGreaterThan(10);
    expect(tx.nonce.length).toBeGreaterThan(10);

    const config = createDefaultSiwcConfig('https://studio.example.com');
    const url = new URL(buildSiwcAuthorizeUrl(config, tx));
    expect(`${url.origin}${url.pathname}`).toBe(
      'https://auth.openai.com/api/accounts/authorize'
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe(config.clientId);
    expect(url.searchParams.get('redirect_uri')).toBe(
      'https://studio.example.com/integrations/openai-oauth-html-studio'
    );
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBe(tx.codeChallenge);
    expect(url.searchParams.get('state')).toBe(tx.state);
    expect(url.searchParams.get('nonce')).toBe(tx.nonce);
    expect(url.searchParams.get('scope')).toContain(
      'chatgpt.tokens.use.direct'
    );
    expect(url.searchParams.get('resource')).toBe('https://api.openai.com/v1');
  });

  it('decodes JWT claims safely, updates themes/sections, and extracts streamed HTML', () => {
    const fakeIdToken = makeFakeJwt({
      sub: 'user_123',
      email: 'builder@openai.example',
      plan: 'plus',
    });
    const claims = decodeJwtPayloadUnsafe(fakeIdToken);
    expect(claims?.sub).toBe('user_123');
    expect(claims?.email).toBe('builder@openai.example');
    expect(claims?.plan).toBe('plus');
    expect(decodeJwtPayloadUnsafe('not-a-jwt')).toBeNull();

    const themed = applyStudioThemeToHtml(
      INITIAL_STUDIO_HTML,
      'clean-editorial'
    );
    expect(themed).toContain('data-theme="clean-editorial"');
    expect(themed).toContain('--bg: #f8fafc;');

    const inserted = upsertHtmlSection(
      themed,
      'pricing',
      '<h2>Pricing</h2><p>Free Tier</p>'
    );
    expect(inserted.mode).toBe('inserted');
    expect(inserted.html).toContain('data-section="pricing"');

    const updated = upsertHtmlSection(
      inserted.html,
      'pricing',
      '<h2>Pricing</h2><p>Pro Plan</p>'
    );
    expect(updated.mode).toBe('updated');
    expect(updated.html).toContain('Pro Plan');
    expect(updated.html).not.toContain('Free Tier');

    const diagnostics = analyzeHtmlDocument(updated.html, true);
    expect(diagnostics.hasDoctype).toBe(true);
    expect(diagnostics.sectionIds).toContain('pricing');

    const extracted = extractHtmlFromStreamBuffer(
      'Here is your page:\n```html\n<!doctype html><html><body><h1>Streamed'
    );
    expect(extracted).toContain('<h1>Streamed');
    expect(extracted).toContain('</body></html>');
  });

  it('mounts embedded @context-action/webmcp tool scope, injects iframe bridge, and unmounts via AbortSignal', async () => {
    const runtime = createOpenAIOAuthHtmlRuntime();
    let activeTheme = 'midnight-neon';
    const unregisterTheme = runtime.registerHandler(
      'html.setTheme',
      (payload) => {
        activeTheme = payload.themeId;
        return { themeId: activeTheme, revision: 1 };
      }
    );

    const toolManager = runtime.asToolManager();
    const ac = new AbortController();
    const scope = await createWebMCPToolScope(toolManager, {
      sessionId: 'unit-webmcp-studio',
      toolNames: ALL_HTML_STUDIO_TOOLS,
      document: runtime.embeddedHost.document,
      signal: ac.signal,
    });

    expect(scope.supported).toBe(true);
    expect(scope.activeTools).toHaveLength(6);
    expect(runtime.embeddedHost.getSnapshot()).toHaveLength(6);

    await runtime.embeddedHost.invokeTool('html.setTheme', {
      themeId: 'terminal-amber',
    });
    expect(activeTheme).toBe('terminal-amber');

    const bridgedHtml = buildWebMCPEnabledPreviewDoc(INITIAL_STUDIO_HTML, 1);
    expect(bridgedHtml).toContain('data-webmcp-bridge="true"');
    expect(bridgedHtml).toContain('window.webmcp');

    ac.abort();
    expect(runtime.embeddedHost.getSnapshot()).toHaveLength(0);
    unregisterTheme();
  });
});
