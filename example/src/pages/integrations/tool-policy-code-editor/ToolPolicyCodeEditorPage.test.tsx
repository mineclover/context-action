import { createAISDKToolScope } from '@context-action/ai-sdk';
import { clearStoredOpenRouterApiKey } from '@context-action/openrouter-browser-storage';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { LiveCodingTurnRunner } from './runtime/toolPolicyEditorPipeline';
import { ToolPolicyCodeEditorPage } from './ToolPolicyCodeEditorPage';

describe('ToolPolicyCodeEditorPage (200-call real-time pipeline & policy gates)', () => {
  afterEach(() => {
    cleanup();
    clearStoredOpenRouterApiKey();
  });

  it('executes all 200 tool calls end-to-end in Autonomous Sandbox + Turbo speed with 0 failed calls', async () => {
    render(<ToolPolicyCodeEditorPage />);

    fireEvent.click(
      screen.getByRole('button', { name: /Autonomous Sandbox/i })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Turbo' }));
    fireEvent.click(
      screen.getByRole('button', { name: '200 Tool Calls 시작' })
    );

    await waitFor(
      () => {
        expect(screen.getByTestId('progress-counter').textContent).toContain(
          '200 / 200 calls (100%)'
        );
        expect(
          screen.getByTestId('playback-status-badge').textContent
        ).toContain('COMPLETED (200/200)');
      },
      { timeout: 12000 }
    );

    const allowedNum = Number(
      screen.getByTestId('stat-allowed').textContent?.replace(/\D+/g, '') ?? 0
    );
    const approvedNum = Number(
      screen.getByTestId('stat-approved').textContent?.replace(/\D+/g, '') ?? 0
    );
    const deniedNum = Number(
      screen.getByTestId('stat-denied').textContent?.replace(/\D+/g, '') ?? 0
    );
    const blockedNum = Number(
      screen.getByTestId('stat-blocked').textContent?.replace(/\D+/g, '') ?? 0
    );
    const failedNum = Number(
      screen.getByTestId('stat-failed').textContent?.replace(/\D+/g, '') ?? 0
    );

    expect(failedNum).toBe(0);
    expect(allowedNum + approvedNum + deniedNum + blockedNum).toBe(200);
    expect(blockedNum).toBeGreaterThanOrEqual(2); // .env & index.html protected probes
    expect(deniedNum).toBeGreaterThanOrEqual(1); // legacy-draft.js delete denied in autonomous-sandbox

    // Final built files should be reflected in workspace preview
    expect(screen.getByText('0 diagnostics')).toBeTruthy();
    const iframe = screen.getByTestId(
      'live-preview-iframe'
    ) as HTMLIFrameElement;
    expect(iframe.srcdoc).toContain('VERIFIED v1.0 · 200 STEPS');
    expect(iframe.srcdoc).toContain('Throughput Sparkline');

    // Switch preview to Before/After split compare and verify both seed and final iframes
    fireEvent.click(screen.getByRole('button', { name: '전/후 비교 (Split)' }));
    const beforeIframe = screen.getByTestId(
      'preview-before-iframe'
    ) as HTMLIFrameElement;
    const afterIframe = screen.getByTestId(
      'preview-after-iframe'
    ) as HTMLIFrameElement;
    expect(beforeIframe.srcdoc).toContain('PulseOps Bootstrapping...');
    expect(afterIframe.srcdoc).toContain('VERIFIED v1.0 · 200 STEPS');

    // Switch code editor to Before/After diff and verify real added/removed diff rows on index.html
    fireEvent.click(screen.getByRole('button', { name: 'index.html' }));
    fireEvent.click(screen.getByRole('button', { name: '전/후 코드 비교' }));
    const diffViewer = screen.getByTestId('code-before-after-diff');
    expect(diffViewer.textContent).toContain('PulseOps Bootstrapping...');
    expect(diffViewer.textContent).toContain('VERIFIED v1.0 · 200 STEPS');

    // Start progression replay and confirm progression starts cleanly from rev.0
    fireEvent.click(screen.getByRole('button', { name: '▶ 전→후 재생' }));
    expect(
      screen.getByRole('button', { name: /재생 중지 \(progression\)/ })
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: /재생 중지 \(progression\)/ })
    );
  });

  it('pauses on balanced structural checkpoint, grants tool-session approval, and approves remaining batch', async () => {
    render(<ToolPolicyCodeEditorPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Turbo' }));
    fireEvent.click(
      screen.getByRole('button', { name: '200 Tool Calls 시작' })
    );

    // Should suspend at first structural call (workspace.createFile config.json)
    await waitFor(
      () => {
        expect(screen.getByTestId('policy-approval-dock')).toBeTruthy();
        expect(
          screen.getByTestId('playback-status-badge').textContent
        ).toContain('AWAITING APPROVAL');
      },
      { timeout: 6000 }
    );

    expect(screen.getByTestId('policy-approval-dock').textContent).toContain(
      'workspace.createFile'
    );

    // Allow workspace.createFile for the session
    fireEvent.click(screen.getByRole('button', { name: '이 도구 세션 허용' }));

    // Next structural checkpoint should be config.updateRuntimePolicy, and TOOL_APPROVED feedback banner must be visible
    await waitFor(
      () => {
        expect(screen.getByTestId('policy-approval-dock')).toBeTruthy();
        expect(
          screen.getByTestId('policy-approval-dock').textContent
        ).toContain('config.updateRuntimePolicy');
        expect(
          screen.getByTestId('decision-feedback-banner').textContent
        ).toContain('TOOL_APPROVED');
        expect(
          screen.getByTestId('decision-feedback-banner').textContent
        ).toContain("세션 규칙 추가: 'workspace.createFile'");
      },
      { timeout: 6000 }
    );

    // Human-First default: human-output-panel shown by default, system-output-panel on demand
    expect(screen.getByTestId('human-output-panel')).toBeTruthy();
    expect(screen.queryByTestId('system-output-panel')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /시스템 출력/ }));
    expect(screen.getByTestId('system-output-panel')).toBeTruthy();
    expect(screen.queryByTestId('human-output-panel')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '분할 보기' }));
    expect(screen.getByTestId('human-output-panel')).toBeTruthy();
    expect(screen.getByTestId('system-output-panel')).toBeTruthy();

    // Allow remaining approvals for the rest of the 200-call run
    fireEvent.click(
      screen.getByRole('button', { name: '남은 승인 모두 허용' })
    );

    await waitFor(
      () => {
        expect(screen.getByTestId('progress-counter').textContent).toContain(
          '200 / 200 calls (100%)'
        );
      },
      { timeout: 12000 }
    );

    const failedNum = Number(
      screen.getByTestId('stat-failed').textContent?.replace(/\D+/g, '') ?? 0
    );
    const approvedNum = Number(
      screen.getByTestId('stat-approved').textContent?.replace(/\D+/g, '') ?? 0
    );
    expect(failedNum).toBe(0);
    expect(approvedNum).toBeGreaterThanOrEqual(2);
  });

  it('handles explicit Deny decision gracefully and supports single-step, abort, and reset', async () => {
    render(<ToolPolicyCodeEditorPage />);

    // Single-step call #1
    fireEvent.click(screen.getByRole('button', { name: '1단계 실행' }));
    await waitFor(
      () => {
        expect(screen.getByTestId('progress-counter').textContent).toContain(
          '1 / 200 calls'
        );
      },
      { timeout: 4000 }
    );

    // Run until balanced structural checkpoint and Deny once
    fireEvent.click(screen.getByRole('button', { name: 'Turbo' }));
    fireEvent.click(
      screen.getByRole('button', { name: '재개 (200까지 실행)' })
    );

    await waitFor(
      () => {
        expect(screen.getByTestId('policy-approval-dock')).toBeTruthy();
      },
      { timeout: 6000 }
    );

    fireEvent.click(screen.getByRole('button', { name: '거절 (Deny)' }));

    // Next checkpoint triggers right after -> confirm TOOL_POLICY_DENIED feedback & abort cleanly
    await waitFor(
      () => {
        expect(screen.getByTestId('policy-approval-dock')).toBeTruthy();
        expect(
          screen.getByTestId('decision-feedback-banner').textContent
        ).toContain('TOOL_POLICY_DENIED');
        expect(
          screen.getByTestId('decision-feedback-banner').textContent
        ).toContain('수정되지 않았습니다');
      },
      { timeout: 6000 }
    );

    const deniedNum = Number(
      screen.getByTestId('stat-denied').textContent?.replace(/\D+/g, '') ?? 0
    );
    expect(deniedNum).toBeGreaterThanOrEqual(1);

    // Clicking "🔍 이 호출 전/후 비교" on the denied call shows identical Before/After
    fireEvent.click(
      screen.getByRole('button', { name: '🔍 이 호출 전/후 비교' })
    );
    await waitFor(() => {
      expect(
        screen.getByTestId('code-before-after-diff').textContent
      ).toContain('동일합니다');
    });

    fireEvent.click(screen.getByRole('button', { name: '중지 (Abort)' }));
    await waitFor(() => {
      expect(screen.getByTestId('playback-status-badge').textContent).toContain(
        'ABORTED'
      );
      expect(screen.queryByTestId('policy-approval-dock')).toBeNull();
    });

    // Reset restores clean 0/200 state
    fireEvent.click(screen.getByRole('button', { name: '초기화' }));
    await waitFor(() => {
      expect(screen.getByTestId('progress-counter').textContent).toContain(
        '0 / 200 calls (0%)'
      );
      expect(screen.getByTestId('playback-status-badge').textContent).toContain(
        'READY'
      );
    });
  });

  it('supports direct manual coding with live preview updates, snapshot commits, diff view, and file create/delete', async () => {
    render(<ToolPolicyCodeEditorPage />);

    // Switch code pane to Direct Edit mode
    fireEvent.click(screen.getByRole('button', { name: '직접 편집' }));
    const editor = screen.getByTestId(
      'direct-code-editor'
    ) as HTMLTextAreaElement;
    expect(editor.value).toContain('PulseOps Bootstrapping...');

    // Protected index.html must NOT show delete button
    expect(screen.queryByTestId('delete-file-btn')).toBeNull();

    // Edit source directly -> live preview reflects edit right away
    const updatedHtml = editor.value.replace(
      'PulseOps Bootstrapping...',
      'Manual Live Coding Works'
    );
    fireEvent.change(editor, { target: { value: updatedHtml } });

    await waitFor(() => {
      const iframe = screen.getByTestId(
        'live-preview-iframe'
      ) as HTMLIFrameElement;
      expect(iframe.srcdoc).toContain('Manual Live Coding Works');
    });

    // Save snapshot -> commits revision and becomes comparable in Before/After diff
    fireEvent.click(screen.getByTestId('manual-save-btn'));
    await waitFor(() => {
      expect(screen.getByText(/최신 스냅샷 \(rev\.1\)/)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '전/후 코드 비교' }));
    const diffViewer = screen.getByTestId('code-before-after-diff');
    expect(diffViewer.textContent).toContain('Manual Live Coding Works');

    // Return to Direct Edit, create a custom file, verify tab, then delete it cleanly
    fireEvent.click(screen.getByRole('button', { name: '직접 편집' }));
    fireEvent.click(screen.getByRole('button', { name: '+ 새 파일' }));
    fireEvent.change(screen.getByTestId('new-file-path-input'), {
      target: { value: 'notes.js' },
    });
    fireEvent.click(screen.getByRole('button', { name: '생성' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'notes.js' })).toBeTruthy();
      expect(screen.getByTestId('delete-file-btn')).toBeTruthy();
    });

    fireEvent.click(screen.getByTestId('delete-file-btn'));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'notes.js' })).toBeNull();
    });
  });

  it('executes real AI coding tool calls through @context-action/ai-sdk with policy approval gates and protected-path guard', async () => {
    const mockRunner: LiveCodingTurnRunner = async (req) => {
      const scope = createAISDKToolScope(req.toolManager, {
        sessionId: req.sessionId,
        toolNames: [
          'workspace.createFile',
          'editor.writeFile',
          'workspace.deleteFile',
        ],
      });
      const invokeTool = (
        name: string,
        input: Record<string, unknown>,
        toolCallId: string
      ) => {
        const tool = scope.tools[name] as unknown as {
          execute: (
            args: Record<string, unknown>,
            opts: { toolCallId: string; messages: unknown[] }
          ) => Promise<unknown>;
        };
        return tool.execute(input, { toolCallId, messages: [] });
      };

      await invokeTool(
        'workspace.createFile',
        {
          path: 'ai-feature.js',
          language: 'javascript',
          source: 'console.log("AI feature active");',
        },
        'ai-call-create'
      );
      await invokeTool(
        'editor.writeFile',
        {
          path: 'index.html',
          source:
            '<!doctype html><html><body><h1>AI Built Live App</h1></body></html>',
          summary: 'index.html AI 라이브 UI 반영',
        },
        'ai-call-write'
      );
      await invokeTool(
        'workspace.deleteFile',
        {
          path: '.env',
          reason: 'Security guard probe',
        },
        'ai-call-env-probe'
      );

      return {
        text: 'ai-feature.js 생성과 index.html 업데이트를 마쳤고 .env 삭제 시도는 가드가 차단했습니다.',
        toolCallCount: 3,
      };
    };

    render(<ToolPolicyCodeEditorPage liveCodingRunner={mockRunner} />);

    // Switch to Real AI Coding mode & store browser-local OpenRouter key
    fireEvent.click(screen.getByRole('button', { name: '실제 AI 코딩' }));
    fireEvent.click(screen.getByRole('button', { name: /OpenRouter 설정/ }));
    fireEvent.change(screen.getByTestId('openrouter-key-input'), {
      target: { value: 'sk-or-v1-test-browser-1234' },
    });
    fireEvent.click(screen.getByTestId('save-openrouter-key-btn'));

    // Submit a live coding prompt
    fireEvent.change(screen.getByTestId('live-coding-prompt-input'), {
      target: { value: '실제 AI 위젯 추가 및 보안 가드 확인' },
    });
    fireEvent.click(screen.getByTestId('run-live-prompt-btn'));

    // Balanced preset requires approval for structural workspace.createFile
    await waitFor(
      () => {
        expect(screen.getByTestId('policy-approval-dock')).toBeTruthy();
        expect(
          screen.getByTestId('policy-approval-dock').textContent
        ).toContain('workspace.createFile');
      },
      { timeout: 6000 }
    );

    fireEvent.click(screen.getByRole('button', { name: '이번 1회 승인' }));

    await waitFor(
      () => {
        expect(
          screen.getByTestId('live-coding-last-reply').textContent
        ).toContain('ai-feature.js 생성');
      },
      { timeout: 6000 }
    );

    const blockedNum = Number(
      screen.getByTestId('stat-blocked').textContent?.replace(/\D+/g, '') ?? 0
    );
    expect(blockedNum).toBeGreaterThanOrEqual(1);

    const approvedNum = Number(
      screen.getByTestId('stat-approved').textContent?.replace(/\D+/g, '') ?? 0
    );
    expect(approvedNum).toBe(1);

    const iframe = screen.getByTestId(
      'live-preview-iframe'
    ) as HTMLIFrameElement;
    expect(iframe.srcdoc).toContain('AI Built Live App');
  });
});
