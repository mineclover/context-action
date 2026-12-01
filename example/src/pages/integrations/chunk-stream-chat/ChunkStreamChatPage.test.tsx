import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GraphemeTypewriter } from './business/chunk-stream-chat-rules';
import { ChunkStreamChatPage } from './ChunkStreamChatPage';

describe('GraphemeTypewriter (Hangul & emoji cluster safety)', () => {
  it('never splits Hangul syllables or emoji ZWJ/surrogate pairs while advancing pace', () => {
    let now = 1000;
    const tw = new GraphemeTypewriter({
      baseRate: 40,
      now: () => now,
    });

    tw.update('한글 테스트 🧩');
    now += 80;
    const partial = tw.tick(now);
    expect(partial.includes('\uFFFD')).toBe(false);

    tw.update('한글 테스트 🧩✨ 완료!', { complete: true });
    now += 300;
    const final = tw.tick(now);
    expect(final).toBe('한글 테스트 🧩✨ 완료!');
  });
});

describe('ChunkStreamChatPage (Optimistic UI, Guard, Streaming, Disconnect/Resume, Tool Cards)', () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('commits optimistic turn immediately, guards empty & duplicate sends, and streams to SEALED', async () => {
    vi.useFakeTimers();
    render(
      <ChunkStreamChatPage
        simulatorStepDelayMs={25}
        reconnectDelayOverrideMs={40}
      />
    );

    // 1. Empty prompt blocked by useActionGuard
    await act(async () => {
      screen.getByTestId('send-prompt-btn').click();
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(screen.getByTestId('chunk-guard-trace').textContent).toContain(
      'EMPTY_PROMPT'
    );

    // 2. Send prompt -> optimistic turn appears immediately + streams
    const composer = screen.getByTestId('chat-composer');
    await act(async () => {
      fireEvent.change(composer, {
        target: { value: '낙관적 업데이트와 스트리밍 검증' },
      });
      await vi.advanceTimersByTimeAsync(20);
      screen.getByTestId('send-prompt-btn').click();
      await vi.advanceTimersByTimeAsync(5);
    });

    expect(screen.getByTestId('user-msg-user-turn-1')).toBeTruthy();
    expect(screen.getByTestId('assistant-msg-assistant-turn-1')).toBeTruthy();

    // 3. Concurrent duplicate send blocked by STREAM_IN_FLIGHT
    await act(async () => {
      fireEvent.change(composer, { target: { value: '중복 전송 시도' } });
      await vi.advanceTimersByTimeAsync(20);
      screen.getByTestId('send-prompt-btn').click();
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(screen.getByTestId('chunk-guard-trace').textContent).toContain(
      'STREAM_IN_FLIGHT'
    );

    // 4. Advance to complete SEALED state
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });

    expect(
      screen.getByTestId('assistant-status-assistant-turn-1').textContent
    ).toBe('SEALED');
    expect(screen.getByTestId('summary-sealed').textContent).toContain('1');
    expect(
      screen.getByTestId('assistant-text-assistant-turn-1').textContent
    ).toContain('🧩✨🚀');
  });

  it('supports optimistic failure rollback and retry recovery', async () => {
    vi.useFakeTimers();
    render(
      <ChunkStreamChatPage
        simulatorStepDelayMs={20}
        reconnectDelayOverrideMs={40}
      />
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('fault-fail-send'));
      await vi.advanceTimersByTimeAsync(20);
      fireEvent.change(screen.getByTestId('chat-composer'), {
        target: { value: '실패 테스트 메시지' },
      });
      await vi.advanceTimersByTimeAsync(20);
      screen.getByTestId('send-prompt-btn').click();
      await vi.advanceTimersByTimeAsync(260);
    });

    expect(screen.getByTestId('connection-state-badge').textContent).toContain(
      '오류'
    );
    expect(screen.getByTestId('retry-turn-btn')).toBeTruthy();
    expect(screen.getByTestId('rollback-turn-btn')).toBeTruthy();

    // Retry rolls back failed turn and succeeds cleanly
    await act(async () => {
      screen.getByTestId('retry-turn-btn').click();
      await vi.advanceTimersByTimeAsync(1200);
    });

    expect(screen.queryByTestId('user-msg-user-turn-1')).toBeNull();
    expect(
      screen.getByTestId('assistant-status-assistant-turn-2').textContent
    ).toBe('SEALED');
  });

  it('recovers cleanly from mid-stream disconnect/Last-Event-ID resume and injected faults', async () => {
    vi.useFakeTimers();
    render(
      <ChunkStreamChatPage
        simulatorStepDelayMs={40}
        reconnectDelayOverrideMs={60}
      />
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('fault-duplicate'));
      fireEvent.click(screen.getByTestId('fault-gap'));
      fireEvent.click(screen.getByTestId('fault-corrupt'));
      await vi.advanceTimersByTimeAsync(20);
      fireEvent.change(screen.getByTestId('chat-composer'), {
        target: { value: '재연결 및 장애 주입 테스트' },
      });
      await vi.advanceTimersByTimeAsync(20);
      screen.getByTestId('send-prompt-btn').click();
      // Let 2 chunks stream, then disconnect
      await vi.advanceTimersByTimeAsync(110);
      screen.getByTestId('disconnect-resume-btn').click();
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(
      screen.getByTestId('assistant-status-assistant-turn-1').textContent
    ).toBe('SEALED');
    expect(screen.getByTestId('summary-recovered').textContent).toContain(
      '재개 1'
    );
    expect(Number(screen.getByTestId('summary-duplicates').textContent)).toBe(
      1
    );
    expect(screen.getByTestId('chunk-guard-trace').textContent).toContain(
      'LAST_EVENT_ID_RESUME'
    );
  });

  it('executes inline @context-action/tool-protocol approval card to update chunkWindowMs live', async () => {
    vi.useFakeTimers();
    render(
      <ChunkStreamChatPage
        simulatorStepDelayMs={20}
        reconnectDelayOverrideMs={40}
      />
    );

    await act(async () => {
      fireEvent.change(screen.getByTestId('chat-composer'), {
        target: { value: '도구(tool)를 호출해서 스트림 정책을 최적화해줘' },
      });
      await vi.advanceTimersByTimeAsync(20);
      screen.getByTestId('send-prompt-btn').click();
      await vi.advanceTimersByTimeAsync(1200);
    });

    expect(screen.getByTestId('tool-card-inspect_stream_metrics')).toBeTruthy();
    expect(screen.getByTestId('tool-card-apply_stream_policy')).toBeTruthy();
    expect(
      screen.getByTestId('tool-card-toggle_fault_resilience_profile')
    ).toBeTruthy();
    expect(screen.getByTestId('summary-window-ms').textContent).toBe('45ms');
    expect(screen.getByTestId('summary-tool-counts').textContent).toBe(
      '(2/1/0)'
    );

    await act(async () => {
      screen.getByTestId('approve-tool-apply_stream_policy').click();
      await vi.advanceTimersByTimeAsync(40);
    });

    expect(screen.getByTestId('summary-window-ms').textContent).toBe('30ms');
    expect(screen.getByTestId('chunk-guard-trace').textContent).toContain(
      'TOOL_APPROVED'
    );
  });

  it('supports 6-tool batch audit with selective approval, high-risk denial, and batch approve/deny', async () => {
    vi.useFakeTimers();
    render(
      <ChunkStreamChatPage
        simulatorStepDelayMs={15}
        reconnectDelayOverrideMs={40}
      />
    );

    // 1. Trigger 6-tool batch scenario (2 auto readOnly + 4 pending approvals)
    await act(async () => {
      fireEvent.change(screen.getByTestId('chat-composer'), {
        target: { value: '전체 도구 6종 감사 배치(batch) 실행해줘' },
      });
      await vi.advanceTimersByTimeAsync(20);
      screen.getByTestId('send-prompt-btn').click();
      await vi.advanceTimersByTimeAsync(1200);
    });

    expect(screen.getByTestId('tool-card-inspect_stream_metrics')).toBeTruthy();
    expect(
      screen.getByTestId('tool-card-inspect_conversation_cache')
    ).toBeTruthy();
    expect(screen.getByTestId('tool-card-apply_stream_policy')).toBeTruthy();
    expect(
      screen.getByTestId('tool-card-toggle_fault_resilience_profile')
    ).toBeTruthy();
    expect(
      screen.getByTestId('tool-card-enable_at_rest_encryption')
    ).toBeTruthy();
    expect(screen.getByTestId('tool-card-purge_unsealed_cache')).toBeTruthy();
    expect(screen.getByTestId('summary-tool-counts').textContent).toBe(
      '(4/2/0)'
    );
    expect(screen.getByTestId('approve-all-tools-btn')).toBeTruthy();

    // 2. Deny high-risk cache purge, then batch-approve remaining 3 cards
    await act(async () => {
      screen.getByTestId('deny-tool-purge_unsealed_cache').click();
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(screen.getByTestId('summary-tool-counts').textContent).toBe(
      '(3/2/1)'
    );
    expect(screen.getByTestId('chunk-guard-trace').textContent).toContain(
      'TOOL_DENIED'
    );

    await act(async () => {
      screen.getByTestId('approve-all-tools-btn').click();
      await vi.advanceTimersByTimeAsync(60);
    });
    expect(screen.getByTestId('summary-tool-counts').textContent).toBe(
      '(0/5/1)'
    );
    expect(screen.getByTestId('summary-window-ms').textContent).toBe('30ms');
    expect(screen.getByTestId('summary-sealed').textContent).toContain(
      'AES-GCM ON'
    );

    // 3. Reset & verify security high-risk batch deny-all keeps encryption OFF
    await act(async () => {
      screen.getByTestId('clear-chat-btn').click();
      await vi.advanceTimersByTimeAsync(30);
      fireEvent.change(screen.getByTestId('chat-composer'), {
        target: { value: '보안 암호화 및 캐시 도구 승인 테스트' },
      });
      await vi.advanceTimersByTimeAsync(20);
      screen.getByTestId('send-prompt-btn').click();
      await vi.advanceTimersByTimeAsync(1000);
    });

    expect(screen.getByTestId('summary-tool-counts').textContent).toBe(
      '(2/1/0)'
    );

    await act(async () => {
      screen.getByTestId('deny-all-tools-btn').click();
      await vi.advanceTimersByTimeAsync(40);
    });
    expect(screen.getByTestId('summary-tool-counts').textContent).toBe(
      '(0/1/2)'
    );
    expect(screen.getByTestId('summary-sealed').textContent).toContain('평문');
  });
});
