import { createAISDKToolScope } from '@context-action/ai-sdk';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OpenAIOAuthHtmlStudioPage } from './OpenAIOAuthHtmlStudioPage';
import {
  ALL_HTML_STUDIO_TOOLS,
  type HtmlStreamRunner,
} from './runtime/openaiOAuthHtmlRuntime';

describe('OpenAIOAuthHtmlStudioPage (OAuth PKCE / Proxy + Embedded WebMCP)', () => {
  afterEach(() => {
    cleanup();
  });

  it('mounts 6 embedded WebMCP tools reliably under React StrictMode, mutates HTML live, toggles AbortSignal unmount, and records traces', async () => {
    render(
      <StrictMode>
        <OpenAIOAuthHtmlStudioPage />
      </StrictMode>
    );

    await waitFor(() => {
      expect(screen.getByTestId('webmcp-scope-badge').textContent).toContain(
        'WebMCP 6 tools'
      );
    });

    // Inject section via Embedded WebMCP host button
    fireEvent.click(screen.getByTestId('webmcp-add-section-btn'));
    await waitFor(() => {
      const iframe = screen.getByTestId(
        'html-live-preview'
      ) as HTMLIFrameElement;
      expect(iframe.srcdoc).toContain(
        '호스트 WebMCP 도구로 실시간 삽입된 섹션'
      );
    });

    // Switch theme via WebMCP console
    fireEvent.click(
      screen.getByRole('button', { name: '테마: Clean Editorial' })
    );
    await waitFor(() => {
      const iframe = screen.getByTestId(
        'html-live-preview'
      ) as HTMLIFrameElement;
      expect(iframe.srcdoc).toContain('data-theme="clean-editorial"');
    });

    // Trace tab records both invocations
    fireEvent.click(screen.getByRole('button', { name: /실시간 호출 추적/ }));
    expect(screen.getByTestId('webmcp-trace-list').textContent).toContain(
      'html.setTheme'
    );
    expect(screen.getByTestId('webmcp-trace-list').textContent).toContain(
      'html.upsertSection'
    );

    // Unmount WebMCP Scope removes all 6 tools via AbortSignal
    fireEvent.click(screen.getByTestId('toggle-webmcp-scope-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('webmcp-scope-badge').textContent).toContain(
        'WebMCP 0 tools'
      );
    });
  });

  it('streams real-time HTML in offline-demo mode and supports direct manual editing', async () => {
    render(<OpenAIOAuthHtmlStudioPage />);

    await waitFor(() => {
      expect(screen.getByTestId('webmcp-scope-badge').textContent).toContain(
        'WebMCP 6 tools'
      );
    });

    fireEvent.change(screen.getByTestId('html-prompt-input'), {
      target: { value: '실시간 SaaS 가격표와 텔레메트리 HTML 생성' },
    });
    fireEvent.click(screen.getByTestId('generate-html-btn'));

    await waitFor(
      () => {
        expect(screen.getByTestId('studio-last-summary').textContent).toContain(
          '오프라인 라이브 데모 스트리밍'
        );
        const iframe = screen.getByTestId(
          'html-live-preview'
        ) as HTMLIFrameElement;
        expect(iframe.srcdoc).toContain(
          '실시간 SaaS 가격표와 텔레메트리 HTML 생성'
        );
      },
      { timeout: 6000 }
    );

    // Direct Edit updates live preview & saves snapshot
    fireEvent.click(screen.getByRole('button', { name: '직접 편집' }));
    const editor = screen.getByTestId(
      'html-direct-editor'
    ) as HTMLTextAreaElement;
    const edited = editor.value.replace(
      '요청 기반 실시간 HTML 빌드',
      '직접 편집한 실시간 HTML 타이틀'
    );
    fireEvent.change(editor, { target: { value: edited } });

    await waitFor(() => {
      const iframe = screen.getByTestId(
        'html-live-preview'
      ) as HTMLIFrameElement;
      expect(iframe.srcdoc).toContain('직접 편집한 실시간 HTML 타이틀');
    });

    fireEvent.click(screen.getByTestId('save-manual-html-btn'));
    fireEvent.click(screen.getByRole('button', { name: /실시간 호출 추적/ }));
    await waitFor(() => {
      expect(screen.getByTestId('webmcp-trace-list').textContent).toContain(
        'html.setDocument'
      );
    });
  });

  it('generates SIWC PKCE S256 authorize URL and executes injected AI SDK stream runner with WebMCP tools', async () => {
    const mockRunner: HtmlStreamRunner = async (req) => {
      const scope = createAISDKToolScope(req.toolManager, {
        sessionId: req.sessionId,
        toolNames: ALL_HTML_STUDIO_TOOLS,
      });
      const setTheme = scope.tools['html.setTheme'] as unknown as {
        execute: (
          input: Record<string, unknown>,
          opts: { toolCallId: string; messages: unknown[] }
        ) => Promise<unknown>;
      };
      const setDocument = scope.tools['html.setDocument'] as unknown as {
        execute: (
          input: Record<string, unknown>,
          opts: { toolCallId: string; messages: unknown[] }
        ) => Promise<unknown>;
      };

      req.onTextDelta('Streaming chunk…', 'Streaming chunk…');
      await setTheme.execute(
        { themeId: 'warm-saas' },
        { toolCallId: 'mock-theme-call', messages: [] }
      );
      await setDocument.execute(
        {
          html: '<!doctype html><html data-theme="warm-saas"><body><h1>OAuth Streamed Page</h1></body></html>',
          summary: 'OpenAI OAuth 실시간 HTML 작성',
        },
        { toolCallId: 'mock-doc-call', messages: [] }
      );

      return {
        summaryText: 'OAuth 스트리밍 HTML 생성 완료',
        toolCallCount: 2,
      };
    };

    render(<OpenAIOAuthHtmlStudioPage htmlStreamRunner={mockRunner} />);

    await waitFor(() => {
      expect(screen.getByTestId('webmcp-scope-badge').textContent).toContain(
        'WebMCP 6 tools'
      );
    });

    // Switch to Sign in with ChatGPT (SIWC) & generate PKCE S256 authorize URL
    fireEvent.click(
      screen.getByRole('button', { name: 'Sign in with ChatGPT (SIWC)' })
    );
    fireEvent.click(screen.getByTestId('toggle-oauth-drawer-btn'));
    fireEvent.click(screen.getByTestId('siwc-login-btn'));

    await waitFor(() => {
      const authLink = screen.getByTestId(
        'siwc-authorize-link'
      ) as HTMLAnchorElement;
      expect(authLink.href).toContain(
        'https://auth.openai.com/api/accounts/authorize'
      );
      expect(authLink.href).toContain('code_challenge_method=S256');
    });

    // Switch to openai-oauth proxy mode and run injected AI stream runner
    fireEvent.click(
      screen.getByRole('button', { name: 'openai-oauth 프록시' })
    );
    fireEvent.change(screen.getByTestId('html-prompt-input'), {
      target: { value: 'OAuth 기반 실시간 HTML 페이지 작성' },
    });
    fireEvent.click(screen.getByTestId('generate-html-btn'));

    await waitFor(() => {
      expect(screen.getByTestId('studio-last-summary').textContent).toContain(
        'OAuth 스트리밍 HTML 생성 완료'
      );
      const iframe = screen.getByTestId(
        'html-live-preview'
      ) as HTMLIFrameElement;
      expect(iframe.srcdoc).toContain('OAuth Streamed Page');
    });
  });

  it('connects to Central Auth SIWC BFF for server-side PKCE authorize URL & HttpOnly session/quota inspection', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.endsWith('/api/siwc/session')) {
          return new Response(
            JSON.stringify({
              authenticated: true,
              user: {
                userKey: 'abc123_builder',
                email: 'builder@chatgpt.example',
                plan: 'pro',
              },
              quota: { used: 1, limit: 25, remaining: 24 },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url.endsWith('/api/siwc/authorize')) {
          return new Response(
            JSON.stringify({
              authorizeUrl:
                'https://auth.openai.com/api/accounts/authorize?response_type=code&client_id=oaiapp_bff&code_challenge_method=S256',
              state: 'bff-state-001',
              codeChallenge: 'bff-challenge-s256',
              redirectUri: 'http://127.0.0.1:4003/api/siwc/callback',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response('Not found', { status: 404 });
      });

    try {
      render(<OpenAIOAuthHtmlStudioPage />);

      fireEvent.click(
        screen.getByRole('button', { name: 'Sign in with ChatGPT (SIWC)' })
      );
      fireEvent.click(screen.getByTestId('toggle-oauth-drawer-btn'));

      fireEvent.click(screen.getByTestId('check-bff-session-btn'));
      await waitFor(() => {
        const summary = screen.getByTestId('bff-session-summary').textContent;
        expect(summary).toContain('abc123_builder');
        expect(summary).toContain('quota: 1/25');
      });

      fireEvent.click(screen.getByTestId('bff-authorize-btn'));
      await waitFor(() => {
        const link = screen.getByTestId(
          'siwc-authorize-link'
        ) as HTMLAnchorElement;
        expect(link.href).toContain('client_id=oaiapp_bff');
        expect(link.href).toContain('code_challenge_method=S256');
      });
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
