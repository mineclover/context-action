import { createAISDKToolScope } from '@context-action/ai-sdk';
import { describe, expect, it } from 'vitest';
import {
  createToolCallPlan200,
  INITIAL_WORKSPACE_FILES,
} from './business/tool-call-plan-200';
import {
  applyMarkerBlockInsert,
  applyTokenUpdate,
  buildCallOutputs,
  buildDecisionFeedbackReceipt,
  collectPhaseMilestones,
  computeLineDiffHighlight,
  computeUnifiedLineDiff,
  evaluateToolPolicy,
  INITIAL_POLICY_OVERRIDES,
  inferLanguageFromPath,
  POLICY_PRESETS,
  validateNewFilePath,
} from './business/tool-policy-editor-rules';
import {
  buildWorkspacePreviewBundle,
  createToolPolicyEditorRuntime,
} from './runtime/toolPolicyEditorPipeline';

describe('tool-call-plan-200 & policy rules (T1)', () => {
  it('generates exactly 200 deterministic sequential calls across all 6 phases and 4 policy tiers', () => {
    const plan = createToolCallPlan200();
    expect(plan).toHaveLength(200);

    const callIds = new Set<string>();
    const phases = new Set<number>();
    const tiers = new Set<string>();

    for (let i = 0; i < plan.length; i += 1) {
      const step = plan[i]!;
      expect(step.index).toBe(i + 1);
      expect(step.callId).toBe(`call-${String(i + 1).padStart(3, '0')}`);
      callIds.add(step.callId);
      phases.add(step.phaseId);
      tiers.add(step.tier);
    }

    expect(callIds.size).toBe(200);
    expect(phases).toEqual(new Set([1, 2, 3, 4, 5, 6]));
    expect(tiers).toEqual(
      new Set(['read', 'patch', 'structural', 'destructive'])
    );

    const protectedProbes = plan.filter(
      (step) =>
        step.toolName === 'workspace.deleteFile' &&
        (step.targetPath === '.env' || step.targetPath === 'index.html')
    );
    expect(protectedProbes.length).toBeGreaterThanOrEqual(2);
  });

  it('always blocks protected-path deletions regardless of tier rule or session overrides', () => {
    for (const targetPath of ['.env', 'index.html', 'config.json']) {
      const result = evaluateToolPolicy({
        toolName: 'workspace.deleteFile',
        targetPath,
        rules: {
          read: 'allow',
          patch: 'allow',
          structural: 'allow',
          destructive: 'allow',
        },
        overrides: {
          allowedTools: ['workspace.deleteFile'],
          allowedTiers: ['destructive'],
          autoApproveRemaining: true,
        },
      });
      expect(result.decision).toBe('deny');
      expect(result.source).toBe('protected-path-guard');
    }

    const tempDelete = evaluateToolPolicy({
      toolName: 'workspace.deleteFile',
      targetPath: 'legacy-draft.js',
      rules: POLICY_PRESETS.balanced.rules,
      overrides: INITIAL_POLICY_OVERRIDES,
    });
    expect(tempDelete.decision).toBe('ask');
    expect(tempDelete.source).toBe('human-approval');
  });

  it('preserves @slot markers, updates CSS tokens, and produces accurate line diffs', () => {
    const html = INITIAL_WORKSPACE_FILES.find((f) => f.path === 'index.html')!;
    const inserted = applyMarkerBlockInsert(
      html.source,
      'kpis',
      '<article class="kpi-card">KPI</article>',
      'html'
    );
    expect(inserted.source).toContain('<!-- @slot:kpis -->');
    expect(inserted.source).toContain(
      '<article class="kpi-card">KPI</article>'
    );

    const diff = computeLineDiffHighlight(html.source, inserted.source, {
      path: 'index.html',
      stepIndex: 1,
      callId: 'call-001',
      toolName: 'editor.insertBlock',
    });
    expect(diff.addedLines.length).toBe(1);
    expect(diff.anchorLine).toBeGreaterThan(10);

    const tokens = INITIAL_WORKSPACE_FILES.find(
      (f) => f.path === 'tokens.css'
    )!;
    const updatedToken = applyTokenUpdate(
      tokens.source,
      'bg-canvas',
      '#090f1e'
    );
    expect(updatedToken.created).toBe(false);
    expect(updatedToken.source).toContain('--bg-canvas: #090f1e;');

    const createdToken = applyTokenUpdate(
      updatedToken.source,
      'custom-glow',
      '0 0 12px cyan'
    );
    expect(createdToken.created).toBe(true);
    expect(createdToken.source).toContain('--custom-glow: 0 0 12px cyan;');
    expect(createdToken.source).toContain('/* @slot:tokens */');

    const preview = buildWorkspacePreviewBundle(INITIAL_WORKSPACE_FILES, 0);
    expect(preview.diagnostics).toEqual([]);
    expect(preview.html).toContain('PulseOps Telemetry Studio');
  });

  it('builds clearly separated humanOutput and systemOutput plus TOOL_APPROVED / TOOL_POLICY_DENIED receipts', () => {
    const approved = buildCallOutputs({
      callId: 'call-011',
      toolName: 'workspace.createFile',
      tier: 'structural',
      targetPath: 'config.json',
      summary: '런타임 설정 매니페스트 config.json 생성',
      status: 'approved',
      policySource: 'human-approval',
      approvalScope: 'tool-session',
      durationMs: 42,
      revision: 5,
      diffBadge: '+10',
      observationJson: '{"name":"workspace.createFile"}',
    });

    expect(approved.outcomeCode).toBe('TOOL_APPROVED');
    expect(approved.humanOutput.verdictLabel).toContain('승인 완료');
    expect(approved.humanOutput.sessionEffect).toContain(
      "'workspace.createFile'"
    );
    expect(approved.systemOutput.outcomeCode).toBe('TOOL_APPROVED');
    expect(approved.systemOutput.observationJson).toBe(
      '{"name":"workspace.createFile"}'
    );

    const receipt = buildDecisionFeedbackReceipt({
      callId: 'call-011',
      stepIndex: 11,
      toolName: 'workspace.createFile',
      targetPath: 'config.json',
      outcomeCode: 'TOOL_APPROVED',
      scope: 'tool-session',
      revision: 5,
      humanOutput: approved.humanOutput,
    });
    expect(receipt.systemTag).toContain('TOOL_APPROVED');
    expect(receipt.systemTag).toContain('scope=tool-session');
    expect(receipt.sessionRuleNote).toContain("'workspace.createFile'");

    const denied = buildCallOutputs({
      callId: 'call-011',
      toolName: 'workspace.createFile',
      tier: 'structural',
      targetPath: 'config.json',
      summary: '런타임 설정 매니페스트 config.json 생성',
      status: 'denied',
      policySource: 'human-approval',
      durationMs: 12,
      revision: 4,
      errorCode: 'TOOL_POLICY_DENIED',
      errorMessage: 'Tool "workspace.createFile" was denied by policy',
    });
    expect(denied.outcomeCode).toBe('TOOL_POLICY_DENIED');
    expect(denied.humanOutput.workspaceEffect).toContain('수정되지 않았습니다');
    expect(denied.systemOutput.errorCode).toBe('TOOL_POLICY_DENIED');
  });

  it('computes accurate LCS unified line diffs and phase milestones for Before/After replay', () => {
    const before = 'line-1\nold-line\nline-3';
    const after = 'line-1\nnew-line-a\nnew-line-b\nline-3';
    const diff = computeUnifiedLineDiff(before, after);
    expect(diff.changed).toBe(true);
    expect(diff.removedCount).toBe(1);
    expect(diff.addedCount).toBe(2);
    expect(diff.rows.map((r) => r.kind)).toEqual([
      'context',
      'removed',
      'added',
      'added',
      'context',
    ]);

    const same = computeUnifiedLineDiff(before, before);
    expect(same.changed).toBe(false);
    expect(same.addedCount).toBe(0);
    expect(same.removedCount).toBe(0);

    const milestones = collectPhaseMilestones([
      {
        revision: 0,
        stepIndex: 0,
        callId: 'call-000',
        phaseId: 0,
        phaseLabel: 'Seed',
        toolName: 'seed',
        targetPath: 'index.html',
        summary: 'seed',
        files: [],
      },
      {
        revision: 6,
        stepIndex: 18,
        callId: 'call-018',
        phaseId: 1,
        phaseLabel: 'P1',
        toolName: 'style.updateToken',
        targetPath: 'tokens.css',
        summary: 'p1',
        files: [],
      },
      {
        revision: 45,
        stepIndex: 60,
        callId: 'call-060',
        phaseId: 2,
        phaseLabel: 'P2',
        toolName: 'editor.insertBlock',
        targetPath: 'style.css',
        summary: 'p2',
        files: [],
      },
      {
        revision: 120,
        stepIndex: 200,
        callId: 'call-200',
        phaseId: 6,
        phaseLabel: 'P6',
        toolName: 'style.updateToken',
        targetPath: 'tokens.css',
        summary: 'p6',
        files: [],
      },
    ]);
    expect(milestones.map((m) => m.revision)).toEqual([0, 6, 45, 120]);
  });

  it('exposes full ToolManagementInterface compatible with @context-action/ai-sdk and validates new file paths', async () => {
    const runtime = createToolPolicyEditorRuntime();
    let writtenSource = '';
    const unregWrite = runtime.registerHandler(
      'editor.writeFile',
      (payload) => {
        writtenSource = payload.source;
        return { path: payload.path, revision: 1 };
      }
    );
    const unregList = runtime.registerHandler('workspace.listFiles', () => ({
      revision: 1,
      fileCount: 1,
      files: [],
    }));

    const toolManager = runtime.asToolManager({
      evaluatePolicy: (input) => {
        const res = evaluateToolPolicy({
          toolName: input.request.params.name as 'editor.writeFile',
          targetPath: String(input.request.params.arguments?.path ?? ''),
          rules: POLICY_PRESETS['autonomous-sandbox'].rules,
          overrides: INITIAL_POLICY_OVERRIDES,
        });
        return res.decision === 'allow' ? 'allow' : 'deny';
      },
    });

    expect(toolManager.listTools().tools).toHaveLength(10);
    expect(toolManager.hasTool('editor.writeFile')).toBe(true);
    expect(toolManager.getToolDefinition('editor.writeFile')?.name).toBe(
      'editor.writeFile'
    );

    const scope = createAISDKToolScope(toolManager, {
      sessionId: 'unit-ai-sdk-test',
      toolNames: ['editor.writeFile', 'workspace.listFiles'],
    });
    expect(scope.activeTools).toEqual([
      'editor.writeFile',
      'workspace.listFiles',
    ]);

    const writeTool = scope.tools['editor.writeFile'] as unknown as {
      execute?: (
        input: { path: string; source: string },
        opts: { toolCallId: string; messages: unknown[] }
      ) => Promise<unknown>;
    };
    await writeTool.execute?.(
      { path: 'index.html', source: '<h1>AI SDK Bridge OK</h1>' },
      { toolCallId: 'ai-sdk-call-1', messages: [] }
    );
    expect(writtenSource).toBe('<h1>AI SDK Bridge OK</h1>');

    // .env edits must be blocked by protected-path-guard even in autonomous-sandbox
    const envBlocked = await toolManager.callTool({
      id: 'ai-sdk-env-probe',
      method: 'tools/call',
      params: {
        name: 'editor.writeFile',
        arguments: { path: '.env', source: 'SECRET=leaked' },
      },
    });
    expect(envBlocked.isError).toBe(true);
    expect(envBlocked.error?.code).toBe('TOOL_POLICY_DENIED');

    expect(inferLanguageFromPath('widget.js')).toBe('javascript');
    expect(inferLanguageFromPath('theme.css')).toBe('css');
    expect(validateNewFilePath('.env', ['index.html']).ok).toBe(false);
    expect(validateNewFilePath('../bad.js', ['index.html']).ok).toBe(false);
    expect(validateNewFilePath('index.html', ['index.html']).ok).toBe(false);
    expect(validateNewFilePath(' widget.js ', ['index.html'])).toEqual({
      ok: true,
      path: 'widget.js',
    });

    unregWrite();
    unregList();
  });
});
