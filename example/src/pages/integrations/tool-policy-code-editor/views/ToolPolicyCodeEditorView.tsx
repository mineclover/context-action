import {
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useToolPolicyCodeEditorActions } from '../actions/useToolPolicyCodeEditorActions';
import { useToolPolicyCodeEditorViewModel } from '../hooks/useToolPolicyCodeEditorViewModel';
import './tool-policy-code-editor.css';

const CODE_LINE_HEIGHT_PX = 23;
const TIMELINE_ROW_HEIGHT_PX = 56;
const TIMELINE_VIEWPORT_HEIGHT_PX = 350;
const TIMELINE_OVERSCAN = 6;

const STATUS_BADGE_MAP: Record<string, { label: string; className: string }> = {
  idle: { label: 'READY', className: 'bg-slate-800 text-slate-200' },
  running: {
    label: 'RUNNING LIVE',
    className: 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40',
  },
  paused: {
    label: 'PAUSED',
    className: 'bg-indigo-500/20 text-indigo-200 border border-indigo-400/40',
  },
  'awaiting-approval': {
    label: 'AWAITING APPROVAL',
    className: 'bg-amber-500/20 text-amber-200 border border-amber-400/50',
  },
  completed: {
    label: 'COMPLETED (200/200)',
    className:
      'bg-emerald-500/20 text-emerald-200 border border-emerald-400/45',
  },
  aborted: {
    label: 'ABORTED',
    className: 'bg-rose-500/20 text-rose-200 border border-rose-400/45',
  },
};

const TIER_BADGE_CLASS: Record<string, string> = {
  read: 'bg-sky-500/15 text-sky-200 border border-sky-400/30',
  patch: 'bg-indigo-500/15 text-indigo-200 border border-indigo-400/30',
  structural: 'bg-amber-500/15 text-amber-200 border border-amber-400/40',
  destructive: 'bg-rose-500/15 text-rose-200 border border-rose-400/40',
};

const ENTRY_STATUS_BADGE: Record<
  string,
  { label: string; className: string; rowBorder: string }
> = {
  allowed: {
    label: 'AUTO_ALLOW',
    className: 'bg-emerald-500/10 text-emerald-300',
    rowBorder: 'border-l-2 border-l-transparent',
  },
  approved: {
    label: 'TOOL_APPROVED',
    className:
      'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 font-semibold',
    rowBorder: 'border-l-4 border-l-cyan-400 bg-cyan-950/15',
  },
  denied: {
    label: 'TOOL_DENIED',
    className:
      'bg-rose-500/20 text-rose-200 border border-rose-400/40 font-semibold',
    rowBorder: 'border-l-4 border-l-rose-500 bg-rose-950/15',
  },
  'blocked-guard': {
    label: 'GUARD_BLOCK',
    className:
      'bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/40 font-semibold',
    rowBorder: 'border-l-4 border-l-fuchsia-500 bg-fuchsia-950/15',
  },
  failed: {
    label: 'FAILED',
    className: 'bg-red-600/25 text-red-200',
    rowBorder: 'border-l-4 border-l-red-500',
  },
};

const FEEDBACK_THEME: Record<
  string,
  {
    container: string;
    badge: string;
    icon: string;
  }
> = {
  TOOL_APPROVED: {
    container: 'border-cyan-500/45 border-l-4 border-l-cyan-400 bg-cyan-950/30',
    badge: 'bg-cyan-400 text-slate-950',
    icon: '✓',
  },
  TOOL_POLICY_DENIED: {
    container: 'border-rose-500/45 border-l-4 border-l-rose-500 bg-rose-950/30',
    badge: 'bg-rose-500 text-white',
    icon: '✕',
  },
  TOOL_GUARD_BLOCKED: {
    container:
      'border-fuchsia-500/45 border-l-4 border-l-fuchsia-500 bg-fuchsia-950/30',
    badge: 'bg-fuchsia-500 text-white',
    icon: '🛡️',
  },
};

export function ToolPolicyCodeEditorView() {
  const actions = useToolPolicyCodeEditorActions();
  const vm = useToolPolicyCodeEditorViewModel();

  const codeScrollerRef = useRef<HTMLDivElement | null>(null);
  const editorGutterRef = useRef<HTMLDivElement | null>(null);
  const timelineScrollerRef = useRef<HTMLDivElement | null>(null);
  const [timelineScrollTop, setTimelineScrollTop] = useState(0);
  const [showPolicyDrawer, setShowPolicyDrawer] = useState(false);
  const [showPhaseDrawer, setShowPhaseDrawer] = useState(false);
  const [showOpenRouterDrawer, setShowOpenRouterDrawer] = useState(false);
  const [openRouterKeyInput, setOpenRouterKeyInput] = useState('');
  const [promptInput, setPromptInput] = useState('');
  const [showNewFileBar, setShowNewFileBar] = useState(false);
  const [newFileInput, setNewFileInput] = useState('');
  const [newFileError, setNewFileError] = useState<string | null>(null);

  // Scroll code viewer to the newest modified line when auto-follow is on
  useEffect(() => {
    if (!vm.ui.followActiveFile || !vm.workspace.activeDiff) return;
    if (vm.workspace.activeDiff.path !== vm.activeFile?.path) return;
    const scroller = codeScrollerRef.current;
    if (!scroller) return;
    const targetTop = Math.max(
      0,
      (vm.workspace.activeDiff.anchorLine - 5) * CODE_LINE_HEIGHT_PX
    );
    scroller.scrollTop = targetTop;
  }, [vm.activeFile?.path, vm.ui.followActiveFile, vm.workspace.activeDiff]);

  // Keep virtualized 200-call timeline scrolled to bottom during live playback
  useEffect(() => {
    if (
      vm.playback.status !== 'running' &&
      vm.playback.status !== 'awaiting-approval'
    ) {
      return;
    }
    const scroller = timelineScrollerRef.current;
    if (!scroller) return;
    const maxTop = Math.max(
      0,
      vm.filteredTimelineEntries.length * TIMELINE_ROW_HEIGHT_PX -
        TIMELINE_VIEWPORT_HEIGHT_PX
    );
    scroller.scrollTop = maxTop;
    setTimelineScrollTop(maxTop);
  }, [vm.filteredTimelineEntries.length, vm.playback.status]);

  const totalEntries = vm.filteredTimelineEntries.length;
  const startIndex = Math.max(
    0,
    Math.floor(timelineScrollTop / TIMELINE_ROW_HEIGHT_PX) - TIMELINE_OVERSCAN
  );
  const visibleCount =
    Math.ceil(TIMELINE_VIEWPORT_HEIGHT_PX / TIMELINE_ROW_HEIGHT_PX) +
    TIMELINE_OVERSCAN * 2;
  const endIndex = Math.min(totalEntries, startIndex + visibleCount);
  const visibleEntries = vm.filteredTimelineEntries.slice(startIndex, endIndex);
  const totalTimelineHeight = totalEntries * TIMELINE_ROW_HEIGHT_PX;

  const activeApproval = vm.pendingApprovals[0] ?? null;
  const activePresetMeta =
    vm.policyPresets.find((p) => p.id === vm.policy.preset) ??
    vm.policyPresets[0];
  const statusMeta =
    STATUS_BADGE_MAP[vm.playback.status] ?? STATUS_BADGE_MAP.idle!;
  const isBusy =
    vm.playback.status === 'running' ||
    vm.playback.status === 'awaiting-approval';
  const isCompleted = vm.playback.currentIndex >= vm.playback.totalCalls;

  const overrideCount =
    vm.policy.overrides.allowedTools.length +
    vm.policy.overrides.allowedTiers.length +
    (vm.policy.overrides.autoApproveRemaining ? 1 : 0);

  const isLiveCodingMode = vm.agent.workspaceMode === 'live-coding';
  const isAgentBusy =
    vm.agent.status === 'running' || vm.agent.status === 'awaiting-approval';

  const handleSaveManualEdit = () => {
    if (!vm.activeFile || vm.isActiveFileSecret) return;
    actions.saveManualFileEdit(vm.activeFile.path, vm.draftSourceValue);
  };

  const handleEditorKeyDown = (ev: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      handleSaveManualEdit();
      return;
    }
    if (ev.key === 'Tab') {
      ev.preventDefault();
      const target = ev.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const value = vm.draftSourceValue;
      const next = `${value.slice(0, start)}  ${value.slice(end)}`;
      if (vm.activeFile) {
        actions.setManualDraft({ path: vm.activeFile.path, source: next });
        globalThis.requestAnimationFrame(() => {
          target.selectionStart = target.selectionEnd = start + 2;
        });
      }
    }
  };

  const handleCreateNewFileSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    const check = vm.validateNewFileName(newFileInput);
    if (!check.ok) {
      setNewFileError(check.error);
      return;
    }
    setNewFileError(null);
    actions.createManualFile(check.path);
    setNewFileInput('');
    setShowNewFileBar(false);
  };

  const handlePromptSubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!promptInput.trim() || isAgentBusy) return;
    const text = promptInput.trim();
    actions.runLiveCodingPrompt(text, vm.agent.model);
    setPromptInput('');
  };

  const handleSaveKeySubmit = (ev: FormEvent) => {
    ev.preventDefault();
    if (!openRouterKeyInput.trim()) return;
    actions.saveOpenRouterKey(openRouterKeyInput);
    setOpenRouterKeyInput('');
    setShowOpenRouterDrawer(false);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 px-4 py-4 pb-20 md:px-6">
      <div className="max-w-[1440px] mx-auto space-y-4">
        {/* ZONE 1: Compact Command & Policy Header (Code + Preview stay above the fold) */}
        <header className="rounded-xl border border-slate-800 bg-slate-900/95 overflow-hidden shadow-md">
          <div className="px-4 py-3.5 space-y-3">
            {/* Row 1: Title, Mode Switch, Status, Primary Actions */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-lg md:text-xl font-bold tracking-tight text-white">
                  Policy-Governed Live Code Editor
                </h1>

                <div
                  data-testid="workspace-mode-switch"
                  className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5"
                >
                  {vm.workspaceModeOptions.map((opt) => {
                    const active = vm.agent.workspaceMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => actions.setWorkspaceMode(opt.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-cyan-500 text-slate-950'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {isLiveCodingMode ? (
                  <>
                    <span
                      data-testid="playback-status-badge"
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${
                        vm.agent.status === 'running'
                          ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                          : vm.agent.status === 'awaiting-approval'
                            ? 'bg-amber-500/20 text-amber-200 border border-amber-400/50'
                            : vm.agent.status === 'error'
                              ? 'bg-rose-500/20 text-rose-200 border border-rose-400/45'
                              : 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/35'
                      }`}
                    >
                      {vm.agent.status === 'running'
                        ? 'AI CODING'
                        : vm.agent.status === 'awaiting-approval'
                          ? 'AWAITING APPROVAL'
                          : vm.agent.status === 'error'
                            ? 'AI ERROR'
                            : 'LIVE READY'}
                    </span>
                    <span
                      data-testid="progress-counter"
                      className="font-mono text-xs font-semibold text-slate-300"
                    >
                      rev.{vm.workspace.revision} · {vm.agent.turns.length}{' '}
                      turns
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      data-testid="playback-status-badge"
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide ${statusMeta.className}`}
                    >
                      {statusMeta.label}
                    </span>
                    <span
                      data-testid="progress-counter"
                      className="font-mono text-xs font-semibold text-slate-300"
                    >
                      {vm.playback.currentIndex} / {vm.playback.totalCalls}{' '}
                      calls ({vm.progressPercent}%)
                    </span>
                  </>
                )}
              </div>

              {isLiveCodingMode ? (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowOpenRouterDrawer((prev) => !prev)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      vm.agent.hasApiKey
                        ? 'border-emerald-500/45 bg-emerald-950/35 text-emerald-200 hover:bg-emerald-950/60'
                        : 'border-amber-500/50 bg-amber-950/35 text-amber-200 hover:bg-amber-950/60'
                    }`}
                  >
                    🔑 OpenRouter 설정{' '}
                    {vm.agent.hasApiKey ? '· 연결됨' : '· 키 필요'}
                  </button>

                  {vm.workspace.revision > 0 ||
                  vm.agent.turns.length > 0 ||
                  vm.playback.currentIndex > 0 ? (
                    <button
                      type="button"
                      onClick={actions.resetWorkspace}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
                    >
                      초기화
                    </button>
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {vm.playback.status === 'running' ? (
                    <button
                      type="button"
                      onClick={actions.pauseReplay}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
                    >
                      일시정지
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy || isCompleted}
                      onClick={actions.startReplay}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 transition-colors"
                    >
                      {vm.playback.currentIndex > 0 && !isCompleted
                        ? '재개 (200까지 실행)'
                        : '200 Tool Calls 시작'}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={isBusy || isCompleted}
                    onClick={actions.stepOnce}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed border border-slate-700 text-slate-100 transition-colors"
                  >
                    1단계 실행
                  </button>

                  {isBusy ? (
                    <button
                      type="button"
                      onClick={actions.abortReplay}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-950/80 hover:bg-rose-900 border border-rose-700/60 text-rose-200 transition-colors"
                    >
                      중지 (Abort)
                    </button>
                  ) : null}

                  {vm.playback.currentIndex > 0 ||
                  vm.playback.status === 'aborted' ||
                  vm.workspace.revision > 0 ? (
                    <button
                      type="button"
                      onClick={actions.resetWorkspace}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition-colors"
                    >
                      초기화
                    </button>
                  ) : null}

                  <div className="flex items-center rounded-lg border border-slate-800 bg-slate-950 p-0.5 ml-1">
                    {vm.speedOptions.map((option) => {
                      const selected = vm.playback.speed === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => actions.setPlaybackSpeed(option.id)}
                          title={`Step delay: ${option.hint}`}
                          className={`px-2 py-1 rounded text-[11px] font-semibold transition-colors ${
                            selected
                              ? 'bg-cyan-500 text-slate-950'
                              : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Live AI Prompt Composer Bar (shown in live-coding mode) */}
            {isLiveCodingMode ? (
              <div className="pt-2 border-t border-slate-800/80 space-y-2">
                <form
                  onSubmit={handlePromptSubmit}
                  className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                >
                  <input
                    type="text"
                    data-testid="live-coding-prompt-input"
                    value={promptInput}
                    onChange={(ev) => setPromptInput(ev.target.value)}
                    placeholder="실제 AI에게 코드 편집 요청 (예: 상단에 실시간 시계 배지와 테마 토글 버튼 추가해줘)"
                    disabled={isAgentBusy}
                    className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <select
                    aria-label="OpenRouter 모델 선택"
                    value={vm.agent.model}
                    onChange={(ev) => actions.setAgentModel(ev.target.value)}
                    disabled={isAgentBusy}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
                  >
                    {vm.liveCodingModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  {isAgentBusy ? (
                    <button
                      type="button"
                      onClick={actions.stopLiveCodingPrompt}
                      className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white shrink-0 transition-colors"
                    >
                      중지
                    </button>
                  ) : (
                    <button
                      type="submit"
                      data-testid="run-live-prompt-btn"
                      disabled={!promptInput.trim()}
                      className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 shrink-0 transition-colors"
                    >
                      AI 실행
                    </button>
                  )}
                </form>

                {showOpenRouterDrawer ? (
                  <form
                    onSubmit={handleSaveKeySubmit}
                    data-testid="openrouter-settings-drawer"
                    className="rounded-lg border border-slate-800 bg-slate-950/85 p-3 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-200">
                        브라우저 로컬 OpenRouter API 키 (
                        {vm.agent.hasApiKey
                          ? `저장됨: ${vm.agent.maskedApiKey}`
                          : '미등록'}
                        )
                      </span>
                      <span className="text-[11px] text-slate-400">
                        키는 이 브라우저의 localStorage에만 저장됩니다.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="password"
                        data-testid="openrouter-key-input"
                        value={openRouterKeyInput}
                        onChange={(ev) =>
                          setOpenRouterKeyInput(ev.target.value)
                        }
                        placeholder="sk-or-v1-..."
                        className="flex-1 min-w-[220px] rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        data-testid="save-openrouter-key-btn"
                        disabled={!openRouterKeyInput.trim()}
                        className="px-3 py-1 rounded-md text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-slate-950 transition-colors"
                      >
                        키 저장
                      </button>
                      {vm.agent.hasApiKey ? (
                        <button
                          type="button"
                          onClick={actions.clearOpenRouterKey}
                          className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-950/70 hover:bg-rose-900 border border-rose-700/60 text-rose-200 transition-colors"
                        >
                          키 삭제
                        </button>
                      ) : null}
                    </div>
                  </form>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-slate-400">추천 요청:</span>
                    {vm.liveCodingPromptPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setPromptInput(preset.prompt)}
                        className="px-2 py-0.5 rounded border border-slate-800 bg-slate-950 text-slate-300 hover:border-cyan-500/45 hover:text-cyan-200 transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                  <span className="text-slate-400">
                    API 키 없이도 하단{' '}
                    <strong className="text-amber-300">직접 편집</strong> 탭으로
                    코드를 바로 작성할 수 있습니다.
                  </span>
                </div>

                {vm.agent.lastError ? (
                  <div
                    data-testid="live-coding-error"
                    className="rounded-lg border border-rose-500/45 bg-rose-950/40 px-3 py-1.5 text-xs text-rose-200"
                  >
                    {vm.agent.lastError}
                  </div>
                ) : null}

                {vm.agent.turns.length > 0
                  ? (() => {
                      const lastTurn =
                        vm.agent.turns[vm.agent.turns.length - 1]!;
                      return (
                        <div
                          data-testid="live-coding-last-reply"
                          className="rounded-lg border border-cyan-500/35 bg-cyan-950/25 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <span className="font-mono text-[11px] text-cyan-300 mr-2">
                              🤖 {lastTurn.model} · {lastTurn.toolCallCount}{' '}
                              calls · r{lastTurn.beforeRevision}→r
                              {lastTurn.afterRevision}
                            </span>
                            <span className="text-slate-100">
                              {lastTurn.reply}
                            </span>
                          </div>
                          {lastTurn.afterRevision > lastTurn.beforeRevision ? (
                            <button
                              type="button"
                              onClick={() => {
                                actions.setCompareRange(
                                  lastTurn.beforeRevision,
                                  lastTurn.afterRevision,
                                  `AI 턴 비교 (r${lastTurn.beforeRevision}→r${lastTurn.afterRevision})`
                                );
                                actions.setCodeViewMode('before-after-diff');
                                actions.setPreviewCompareMode('split-compare');
                              }}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-amber-200 shrink-0 transition-colors"
                            >
                              🔍 AI 작업 전/후 비교
                            </button>
                          ) : null}
                        </div>
                      );
                    })()
                  : null}
              </div>
            ) : null}

            {/* Row 2: Compact Preset Segmented Control + Progressive Disclosures */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-400 mr-1">
                  실행 정책
                </span>
                <div className="inline-flex rounded-lg border border-slate-800 bg-slate-950 p-0.5">
                  {vm.policyPresets.map((preset) => {
                    const active = vm.policy.preset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        title={preset.description}
                        onClick={() => actions.applyPolicyPreset(preset.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                          active
                            ? 'bg-slate-800 text-cyan-300 font-semibold'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                {overrideCount > 0 ? (
                  <button
                    type="button"
                    onClick={actions.clearSessionOverrides}
                    className="px-2 py-1 rounded-md border border-cyan-500/35 bg-cyan-950/40 text-cyan-200 hover:bg-cyan-950/70 text-[11px]"
                    title="세션 허용 규칙 초기화"
                  >
                    세션 허용 {overrideCount}개 ×
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => setShowPolicyDrawer((prev) => !prev)}
                  className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                    showPolicyDrawer
                      ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                      : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  정책 규칙 설정 {showPolicyDrawer ? '▲' : '▾'}
                </button>

                {!isLiveCodingMode ? (
                  <button
                    type="button"
                    onClick={() => setShowPhaseDrawer((prev) => !prev)}
                    className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                      showPhaseDrawer
                        ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-200'
                        : 'border-slate-800 bg-slate-950 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    진행 요약 · 6단계 {showPhaseDrawer ? '▲' : '▾'}
                  </button>
                ) : null}
              </div>
            </div>

            {/* Optional Disclosure A: Detailed Policy Rules Matrix */}
            {showPolicyDrawer ? (
              <div className="pt-2.5 border-t border-slate-800/80 space-y-2.5">
                {activePresetMeta ? (
                  <p className="text-xs text-slate-300">
                    <strong className="text-white">
                      {activePresetMeta.label}:
                    </strong>{' '}
                    {activePresetMeta.description}
                  </p>
                ) : null}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
                  {vm.policyTiers.map((tierRow) => (
                    <div
                      key={tierRow.tier}
                      className="rounded-lg border border-slate-800 bg-slate-950/75 p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-100">
                          {tierRow.label}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono uppercase ${
                            TIER_BADGE_CLASS[tierRow.tier]
                          }`}
                        >
                          {tierRow.tier}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">
                        {tierRow.description}
                      </div>
                      <div className="grid grid-cols-3 gap-1">
                        {vm.decisionChoices.map((choice) => {
                          const isSelected = tierRow.decision === choice.value;
                          return (
                            <button
                              key={choice.value}
                              type="button"
                              onClick={() =>
                                actions.setTierPolicy(
                                  tierRow.tier,
                                  choice.value
                                )
                              }
                              className={`py-1 rounded text-[11px] font-semibold transition-colors ${
                                isSelected
                                  ? choice.value === 'allow'
                                    ? 'bg-emerald-500 text-slate-950'
                                    : choice.value === 'ask'
                                      ? 'bg-amber-400 text-slate-950'
                                      : 'bg-rose-500 text-white'
                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              }`}
                            >
                              {choice.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Optional Disclosure B: 6-Phase Pipeline & Runtime Telemetry */}
            {showPhaseDrawer ? (
              <div className="pt-2.5 border-t border-slate-800/80 space-y-2.5">
                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-300">
                  <span>
                    Workspace{' '}
                    <strong className="font-mono text-white">
                      rev.{vm.workspace.revision}
                    </strong>
                  </span>
                  <span>
                    Elapsed{' '}
                    <strong className="font-mono text-white">
                      {vm.elapsedMs}ms
                    </strong>
                  </span>
                  {vm.nextUpcomingStep && !isCompleted ? (
                    <span className="truncate max-w-[480px]">
                      Next:{' '}
                      <code className="text-cyan-300 font-mono">
                        {vm.nextUpcomingStep.callId}
                      </code>{' '}
                      {vm.nextUpcomingStep.toolName} (
                      {vm.nextUpcomingStep.targetPath})
                    </span>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                  {vm.phaseSummaries.map((phase) => {
                    const pct = Math.round(
                      (phase.completed / Math.max(1, phase.total)) * 100
                    );
                    const done = phase.completed >= phase.total;
                    return (
                      <div
                        key={phase.phaseId}
                        className="rounded-lg border border-slate-800 bg-slate-950/75 px-2.5 py-2 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px]">
                          <span className="text-slate-200 font-medium truncate">
                            {phase.phaseLabel}
                          </span>
                          <span className="font-mono text-slate-400 shrink-0">
                            {phase.completed}/{phase.total}
                          </span>
                        </div>
                        <div className="h-1 rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full transition-all duration-150 ${
                              done ? 'bg-emerald-400' : 'bg-cyan-400'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Active Security Guard Alert (only rendered after a real guard block) */}
            {vm.policy.lastGuardBanner ? (
              <div className="rounded-lg border border-fuchsia-500/40 bg-fuchsia-950/30 px-3 py-1.5 text-xs text-fuchsia-200 flex items-center justify-between gap-2">
                <span>🛡️ {vm.policy.lastGuardBanner}</span>
                <span className="font-mono text-[11px] text-fuchsia-300 shrink-0">
                  fail-closed
                </span>
              </div>
            ) : null}
          </div>

          {/* Slim Edge Progress Line */}
          <div className="h-1 w-full bg-slate-800">
            <div
              className="h-full bg-gradient-to-r from-cyan-400 via-indigo-400 to-emerald-400 transition-all duration-150"
              style={{ width: `${vm.progressPercent}%` }}
            />
          </div>
        </header>

        {/* ZONE 2: Primary Workspace Above the Fold (Code/Decisions 7/12 + Result Preview 5/12) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* LEFT: Interactive Approval / Feedback + Clean Code Editor */}
          <section className="lg:col-span-7 min-w-0 space-y-3.5">
            {activeApproval ? (
              <div
                data-testid="policy-approval-dock"
                className="tp-approval-dock rounded-xl border border-amber-400/70 bg-amber-950/30 p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-400 text-slate-950">
                      승인 필요
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-mono uppercase ${
                        TIER_BADGE_CLASS[activeApproval.tier]
                      }`}
                    >
                      {activeApproval.tier}
                    </span>
                  </div>
                  <span className="font-mono text-xs text-amber-200/90">
                    #{activeApproval.stepIndex} · {activeApproval.name} →{' '}
                    {activeApproval.targetPath}
                  </span>
                </div>

                <div>
                  <h2 className="text-base font-bold text-white">
                    {activeApproval.summary}
                  </h2>
                  <p className="text-xs text-slate-200 mt-1 leading-relaxed">
                    {activeApproval.rationale}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-emerald-100 leading-relaxed">
                    <span className="font-semibold text-emerald-300 block text-[11px] mb-0.5">
                      ✓ 승인 시
                    </span>
                    {activeApproval.approveEffectHint}
                  </div>
                  <div className="rounded-lg border border-rose-500/30 bg-rose-950/30 px-3 py-2 text-rose-100 leading-relaxed">
                    <span className="font-semibold text-rose-300 block text-[11px] mb-0.5">
                      ✕ 거절 시
                    </span>
                    {activeApproval.denyEffectHint}
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      actions.resolveApproval(
                        activeApproval.id,
                        'allow',
                        'once'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors"
                  >
                    이번 1회 승인
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      actions.resolveApproval(
                        activeApproval.id,
                        'allow',
                        'tool-session'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition-colors"
                  >
                    이 도구 세션 허용
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      actions.resolveApproval(
                        activeApproval.id,
                        'allow',
                        'tier-session'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-500 hover:bg-indigo-400 text-white transition-colors"
                  >
                    {activeApproval.tier} 등급 세션 허용
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      actions.resolveApproval(
                        activeApproval.id,
                        'allow',
                        'all-remaining'
                      )
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-400 hover:bg-amber-300 text-slate-950 transition-colors"
                  >
                    남은 승인 모두 허용
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      actions.resolveApproval(activeApproval.id, 'deny', 'once')
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors ml-auto"
                  >
                    거절 (Deny)
                  </button>
                </div>

                {activeApproval.safeArgumentPreview ? (
                  <details className="text-[11px] text-slate-400">
                    <summary className="cursor-pointer hover:text-slate-200 select-none">
                      ⚙️ 시스템 요청 세부 정보
                    </summary>
                    <div className="mt-1.5 rounded bg-slate-950/90 px-3 py-2 font-mono text-amber-200/85 overflow-x-auto">
                      call={activeApproval.toolCallId} · safePreview:{' '}
                      {activeApproval.safeArgumentPreview}
                    </div>
                  </details>
                ) : null}
              </div>
            ) : null}

            {/* Clean Decision Feedback Banner */}
            {vm.lastDecisionFeedback
              ? (() => {
                  const fb = vm.lastDecisionFeedback;
                  const theme =
                    FEEDBACK_THEME[fb.outcomeCode] ??
                    FEEDBACK_THEME.TOOL_APPROVED!;
                  return (
                    <div
                      key={fb.id}
                      data-testid="decision-feedback-banner"
                      className={`tp-decision-banner rounded-xl border px-4 py-3 space-y-1.5 ${theme.container}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] font-bold font-mono ${theme.badge}`}
                          >
                            {theme.icon} {fb.outcomeCode}
                          </span>
                          <span className="text-xs sm:text-sm font-bold text-white">
                            {fb.humanTitle}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              actions.compareSelectedCall(fb.callId)
                            }
                            className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-amber-200 transition-colors"
                          >
                            🔍 이 호출 전/후 비교
                          </button>
                          <button
                            type="button"
                            onClick={actions.dismissDecisionFeedback}
                            aria-label="피드백 배너 닫기"
                            className="text-xs text-slate-400 hover:text-white px-1"
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-slate-200 leading-relaxed">
                        {fb.humanDetail}
                      </p>

                      {fb.sessionRuleNote ? (
                        <div className="inline-flex items-center rounded border border-cyan-400/35 bg-cyan-950/50 px-2 py-0.5 text-[11px] text-cyan-200">
                          🔑 {fb.sessionRuleNote}
                        </div>
                      ) : null}

                      <div className="text-[10px] font-mono text-slate-400 pt-0.5">
                        {fb.systemTag}
                      </div>
                    </div>
                  );
                })()
              : null}

            {/* Ultra-compact Decision Receipt History */}
            {vm.decisionReceipts.length > 0 ? (
              <div
                data-testid="decision-receipt-strip"
                className="tp-scroll flex items-center gap-1.5 overflow-x-auto pb-0.5"
              >
                <span className="text-[11px] text-slate-400 shrink-0 mr-1">
                  결정 이력:
                </span>
                {vm.decisionReceipts.slice(0, 6).map((receipt) => {
                  const chipStyle =
                    receipt.outcomeCode === 'TOOL_APPROVED'
                      ? 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200'
                      : receipt.outcomeCode === 'TOOL_POLICY_DENIED'
                        ? 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                        : 'border-fuchsia-500/35 bg-fuchsia-500/10 text-fuchsia-200';
                  return (
                    <button
                      key={receipt.id}
                      type="button"
                      onClick={() => actions.selectTimelineCall(receipt.callId)}
                      className={`px-2 py-0.5 rounded border text-[11px] font-mono shrink-0 transition-colors hover:brightness-125 ${chipStyle}`}
                    >
                      #{receipt.stepIndex} {receipt.outcomeCode}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {/* Clean Code Viewer */}
            <div className="rounded-xl border border-slate-800 bg-slate-900/95 overflow-hidden shadow-lg">
              <div className="border-b border-slate-800 bg-slate-950/90 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 max-w-full flex-1">
                  <div className="tp-scroll flex items-center gap-1 overflow-x-auto min-w-0 flex-1">
                    {vm.workspace.files.map((file) => {
                      const isActive = vm.activeFile?.path === file.path;
                      const justEdited =
                        vm.workspace.activeDiff?.path === file.path;
                      return (
                        <button
                          key={file.path}
                          type="button"
                          aria-label={file.path}
                          onClick={() => actions.selectFile(file.path)}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-mono text-xs shrink-0 transition-colors ${
                            isActive
                              ? 'bg-slate-800 text-white border border-cyan-500/45 font-semibold'
                              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900 border border-transparent'
                          }`}
                        >
                          {file.secret ? (
                            <span aria-hidden="true" className="text-[10px]">
                              🔒
                            </span>
                          ) : justEdited ? (
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-amber-400"
                            />
                          ) : file.origin === 'created' ? (
                            <span
                              aria-hidden="true"
                              className="w-1.5 h-1.5 rounded-full bg-emerald-400"
                            />
                          ) : null}
                          <span>{file.path}</span>
                        </button>
                      );
                    })}
                  </div>

                  {vm.compare.codeMode === 'edit' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewFileBar((prev) => !prev);
                        setNewFileError(null);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold text-cyan-300 hover:bg-cyan-500/15 border border-cyan-500/35 shrink-0 transition-colors"
                    >
                      + 새 파일
                    </button>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <div className="flex items-center rounded-md border border-slate-800 bg-slate-900 p-0.5">
                    {vm.codeViewModeOptions.map((opt) => {
                      const active = vm.compare.codeMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => actions.setCodeViewMode(opt.id)}
                          className={`px-2.5 py-0.5 rounded text-xs font-medium transition-colors ${
                            active
                              ? 'bg-amber-400 text-slate-950 font-semibold'
                              : 'text-slate-300 hover:text-white'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {vm.compare.codeMode !== 'edit' ? (
                    <label className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={vm.ui.followActiveFile}
                        onChange={(ev) =>
                          actions.setFollowActiveFile(ev.target.checked)
                        }
                        className="rounded border-slate-600 bg-slate-900 text-cyan-400"
                      />
                      자동 추적
                    </label>
                  ) : null}
                </div>
              </div>

              {/* Inline New File Creator (when + 새 파일 is open) */}
              {vm.compare.codeMode === 'edit' && showNewFileBar ? (
                <form
                  onSubmit={handleCreateNewFileSubmit}
                  className="px-3.5 py-2 border-b border-slate-800/80 bg-slate-900/95 flex flex-wrap items-center gap-2 text-xs"
                >
                  <input
                    type="text"
                    data-testid="new-file-path-input"
                    value={newFileInput}
                    onChange={(ev) => {
                      setNewFileInput(ev.target.value);
                      setNewFileError(null);
                    }}
                    placeholder="파일명 (예: widget.js 또는 custom.css)"
                    className="flex-1 min-w-[200px] rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1 rounded-md font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors"
                  >
                    생성
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowNewFileBar(false);
                      setNewFileError(null);
                    }}
                    className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                  >
                    취소
                  </button>
                  {newFileError ? (
                    <span className="w-full text-[11px] text-rose-300">
                      {newFileError}
                    </span>
                  ) : null}
                </form>
              ) : null}

              {/* Contextual Edit / Diff Sub-bar */}
              {vm.compare.codeMode === 'edit' ? (
                <div className="px-3.5 py-1.5 border-b border-slate-800/80 bg-slate-900/90 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 font-mono">
                    <span className="text-slate-200 font-semibold">
                      {vm.activeFile?.path}
                    </span>
                    <span className="text-slate-400">
                      {vm.draftLineCount} lines
                    </span>
                    {vm.isDraftDirty ? (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 font-sans text-[11px]">
                        저장 전 (프리뷰 실시간 반영 중)
                      </span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-sans text-[11px]">
                        최신 스냅샷 (rev.{vm.workspace.revision})
                      </span>
                    )}
                  </div>

                  {!vm.isActiveFileSecret ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {vm.isDraftDirty ? (
                        <button
                          type="button"
                          onClick={() => actions.setManualDraft(null)}
                          className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-medium transition-colors"
                        >
                          되돌리기
                        </button>
                      ) : null}
                      <button
                        type="button"
                        data-testid="manual-save-btn"
                        disabled={!vm.isDraftDirty}
                        onClick={handleSaveManualEdit}
                        className="px-2.5 py-1 rounded-md bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 text-[11px] font-semibold transition-colors"
                      >
                        스냅샷 저장 (⌘S)
                      </button>
                      {!vm.isActiveFileProtected && vm.activeFile ? (
                        <button
                          type="button"
                          data-testid="delete-file-btn"
                          onClick={() =>
                            actions.deleteManualFile(vm.activeFile!.path)
                          }
                          className="px-2 py-1 rounded-md bg-rose-950/70 hover:bg-rose-900 border border-rose-700/50 text-rose-200 text-[11px] font-medium transition-colors"
                        >
                          파일 삭제
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : vm.compare.codeMode === 'before-after-diff' ||
                (vm.workspace.activeDiff &&
                  vm.workspace.activeDiff.path === vm.activeFile?.path) ? (
                <div className="px-3.5 py-1.5 border-b border-slate-800/80 bg-slate-900/90 flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  {vm.compare.codeMode === 'before-after-diff' ? (
                    <>
                      <span className="text-amber-300">
                        rev.{vm.beforeSnapshot.revision} (Before) → rev.
                        {vm.afterSnapshot.revision} (After)
                      </span>
                      {vm.activeFileUnifiedDiff.changed ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                          +{vm.activeFileUnifiedDiff.addedCount} / -
                          {vm.activeFileUnifiedDiff.removedCount}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                          변경 없음
                        </span>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="text-slate-300">
                        {vm.activeFile?.path} · {vm.editorLines.length} lines
                      </span>
                      <span
                        data-testid="active-diff-badge"
                        className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300"
                      >
                        {vm.workspace.activeDiff!.callId} · +
                        {vm.workspace.activeDiff!.addedLines.length} ~
                        {vm.workspace.activeDiff!.changedLines.length} @L
                        {vm.workspace.activeDiff!.anchorLine}
                      </span>
                    </>
                  )}
                </div>
              ) : null}

              {/* Code, Interactive Editor, or Diff Viewport */}
              {vm.compare.codeMode === 'edit' ? (
                vm.isActiveFileSecret ? (
                  <div className="h-[500px] bg-[#0b101d] p-4">
                    <div className="rounded-lg border border-fuchsia-500/35 bg-fuchsia-950/25 p-3.5 text-xs text-fuchsia-200 font-sans">
                      🔒 보호된 자격증명 파일(
                      <code className="font-mono">{vm.activeFile?.path}</code>
                      )은 직접 편집 및 삭제가 차단되어 있습니다.
                    </div>
                  </div>
                ) : (
                  <div className="tp-code-editor-wrap">
                    <div
                      ref={editorGutterRef}
                      aria-hidden="true"
                      className="tp-code-gutter"
                    >
                      {Array.from(
                        { length: vm.draftLineCount },
                        (_, idx) => idx + 1
                      ).map((lineNo) => (
                        <div key={lineNo}>{lineNo}</div>
                      ))}
                    </div>
                    <textarea
                      data-testid="direct-code-editor"
                      aria-label={`${vm.activeFile?.path ?? 'file'} 코드 직접 편집`}
                      spellCheck={false}
                      value={vm.draftSourceValue}
                      onKeyDown={handleEditorKeyDown}
                      onScroll={(ev) => {
                        if (editorGutterRef.current) {
                          editorGutterRef.current.scrollTop =
                            ev.currentTarget.scrollTop;
                        }
                      }}
                      onChange={(ev) => {
                        if (!vm.activeFile) return;
                        actions.setManualDraft({
                          path: vm.activeFile.path,
                          source: ev.target.value,
                        });
                      }}
                      className="tp-code-textarea tp-scroll"
                    />
                  </div>
                )
              ) : vm.compare.codeMode === 'before-after-diff' ? (
                <div
                  data-testid="code-before-after-diff"
                  className="tp-scroll h-[500px] overflow-auto bg-[#0b101d] font-mono text-[13px] leading-[23px] py-2"
                >
                  {!vm.activeFileUnifiedDiff.changed ? (
                    <div className="mx-4 mb-3 rounded-lg border border-slate-800 bg-slate-900/90 px-3.5 py-2.5 text-xs text-slate-200 font-sans">
                      rev.{vm.beforeSnapshot.revision} → rev.
                      {vm.afterSnapshot.revision} 구간에서{' '}
                      <code className="text-cyan-300 font-mono">
                        {vm.activeFile?.path}
                      </code>
                      는 동일합니다 (읽기·검증 호출이거나 거절/가드 차단으로
                      원본이 보존됨).
                    </div>
                  ) : null}

                  {vm.activeFileUnifiedDiff.rows.map((row, idx) => {
                    const rowClass =
                      row.kind === 'added'
                        ? 'tp-diff-added'
                        : row.kind === 'removed'
                          ? 'tp-diff-removed'
                          : 'tp-diff-context';
                    const sign =
                      row.kind === 'added'
                        ? '+'
                        : row.kind === 'removed'
                          ? '-'
                          : ' ';
                    return (
                      <div
                        key={`diff-${vm.activeFile?.path}-${idx}`}
                        className={`flex px-3 whitespace-pre ${rowClass}`}
                        style={{ minHeight: `${CODE_LINE_HEIGHT_PX}px` }}
                      >
                        <span className="w-8 pr-1.5 text-right select-none text-slate-500 shrink-0 text-xs">
                          {row.beforeLine ?? ''}
                        </span>
                        <span className="w-8 pr-2.5 text-right select-none text-slate-500 shrink-0 text-xs">
                          {row.afterLine ?? ''}
                        </span>
                        <span className="w-4 select-none shrink-0 font-bold">
                          {sign}
                        </span>
                        <span>{row.text.length > 0 ? row.text : ' '}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div
                  ref={codeScrollerRef}
                  data-testid="live-code-viewer"
                  className="tp-scroll h-[500px] overflow-auto bg-[#0b101d] font-mono text-[13px] leading-[23px] py-2"
                >
                  {vm.activeFile?.secret ? (
                    <div className="m-4 rounded-lg border border-fuchsia-500/35 bg-fuchsia-950/25 p-3.5 text-xs text-fuchsia-200 font-sans">
                      🔒 보호된 자격증명 파일(
                      <code className="font-mono">{vm.activeFile.path}</code>) —
                      마스킹 및 삭제 보호 정책이 적용 중입니다.
                    </div>
                  ) : null}

                  {vm.editorLines.map((line) => {
                    const rowClass =
                      line.diffKind === 'added'
                        ? 'tp-line-added'
                        : line.diffKind === 'changed'
                          ? 'tp-line-changed'
                          : 'tp-line-normal';
                    return (
                      <div
                        key={`${vm.activeFile?.path}-${line.lineNumber}`}
                        className={`flex px-3 whitespace-pre ${rowClass}`}
                        style={{ height: `${CODE_LINE_HEIGHT_PX}px` }}
                      >
                        <span className="w-9 pr-3 text-right select-none text-slate-500 shrink-0 text-xs">
                          {line.lineNumber}
                        </span>
                        <span className="text-slate-100">
                          {line.text.length > 0 ? line.text : ' '}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* RIGHT: Clean Live Result Preview + Progressive Compare Controls */}
          <section className="lg:col-span-5 min-w-0">
            <div className="rounded-xl border border-slate-800 bg-slate-900/95 overflow-hidden shadow-lg">
              <div className="border-b border-slate-800 bg-slate-950/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                    결과 미리보기
                  </h2>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-mono ${
                      vm.workspace.diagnostics.length === 0
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {vm.workspace.diagnostics.length === 0
                      ? '0 diagnostics'
                      : `${vm.workspace.diagnostics.length} issues`}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    actions.setPreviewEnabled(!vm.ui.previewEnabled)
                  }
                  className="text-xs font-medium text-slate-300 hover:text-cyan-300"
                >
                  {vm.ui.previewEnabled ? '프리뷰 숨기기' : '프리뷰 켜기'}
                </button>
              </div>

              {/* Progressive Compare & Replay Controls (clean caption when rev=0; full controls once edits exist) */}
              <div
                data-testid="preview-compare-controls"
                className="border-b border-slate-800 bg-slate-900/80 px-4 py-2.5"
              >
                {vm.maxRevision === 0 ? (
                  <p className="text-xs text-slate-400">
                    직접 편집(저장), AI 코딩 또는 200-Call 실행 후 적용 전/후
                    결과 비교 및 타임라인 재생이 활성화됩니다.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {vm.previewModeOptions.map((opt) => {
                          const active = vm.compare.previewMode === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                actions.setPreviewCompareMode(opt.id)
                              }
                              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                                active
                                  ? 'bg-cyan-500 text-slate-950 font-semibold'
                                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={actions.flipBeforeAfter}
                        className="px-2 py-1 rounded-md text-xs font-medium bg-slate-800 hover:bg-slate-700 text-amber-200 border border-slate-700 transition-colors"
                      >
                        ⇄ 뒤집기
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {vm.compare.replayMode === 'idle' ? (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              actions.startCompareReplay('progression')
                            }
                            className="px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors"
                          >
                            ▶ 전→후 재생
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              actions.startCompareReplay('ab-flip')
                            }
                            className="px-2.5 py-1 rounded-md text-xs font-medium bg-indigo-500/90 hover:bg-indigo-400 text-white transition-colors"
                          >
                            ⇄ A/B 번갈아 재생
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={actions.stopCompareReplay}
                          className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors"
                        >
                          ⏹ 재생 중지 ({vm.compare.replayMode})
                        </button>
                      )}
                      <span className="font-mono text-xs text-slate-400 ml-auto">
                        r{vm.beforeSnapshot.revision} vs r
                        {vm.afterSnapshot.revision} / {vm.maxRevision}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <input
                        type="range"
                        aria-label="적용 후 리비전 타임라인"
                        data-testid="revision-scrubber"
                        min={0}
                        max={vm.maxRevision}
                        value={vm.afterSnapshot.revision}
                        onChange={(ev) =>
                          actions.setCompareRange(
                            vm.compare.beforeRevision,
                            Number(ev.target.value),
                            null
                          )
                        }
                        className="w-full accent-cyan-400 cursor-pointer"
                      />
                      <div className="flex flex-wrap gap-1">
                        {vm.phaseMilestones.map((m) => {
                          const isTarget =
                            vm.afterSnapshot.revision === m.revision;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() =>
                                actions.setCompareRange(
                                  0,
                                  m.revision,
                                  `${m.label} 시점 비교`
                                )
                              }
                              className={`px-2 py-0.5 rounded text-[11px] font-mono transition-colors ${
                                isTarget
                                  ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/45'
                                  : 'bg-slate-800 text-slate-300 hover:text-white'
                              }`}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {!vm.ui.previewEnabled ? (
                <div className="h-[160px] flex items-center justify-center text-xs text-slate-400">
                  프리뷰 일시 숨김
                </div>
              ) : vm.compare.previewMode === 'split-compare' ? (
                <div className="divide-y divide-slate-800">
                  <div>
                    <div className="px-4 py-1 bg-amber-950/35 text-amber-200 text-[11px] font-mono flex items-center justify-between">
                      <span>BEFORE · rev.{vm.beforeSnapshot.revision}</span>
                      <span className="truncate max-w-[200px]">
                        {vm.beforeSnapshot.summary}
                      </span>
                    </div>
                    <iframe
                      title="PulseOps Before Preview"
                      data-testid="preview-before-iframe"
                      sandbox="allow-scripts"
                      srcDoc={vm.beforePreviewHtml}
                      className="w-full h-[215px] bg-slate-950 border-0"
                    />
                  </div>
                  <div>
                    <div className="px-4 py-1 bg-emerald-950/35 text-emerald-200 text-[11px] font-mono flex items-center justify-between">
                      <span>AFTER · rev.{vm.afterSnapshot.revision}</span>
                      <span className="truncate max-w-[200px]">
                        {vm.afterSnapshot.summary}
                      </span>
                    </div>
                    <iframe
                      title="PulseOps After Preview"
                      data-testid="preview-after-iframe"
                      sandbox="allow-scripts"
                      srcDoc={vm.afterPreviewHtml}
                      className="w-full h-[215px] bg-slate-950 border-0"
                    />
                  </div>
                </div>
              ) : vm.compare.previewMode === 'before-only' ? (
                <div>
                  <div className="px-4 py-1 bg-amber-950/40 text-amber-200 text-[11px] font-mono flex items-center justify-between">
                    <span>
                      BEFORE · rev.{vm.beforeSnapshot.revision}{' '}
                      {vm.compare.replayMode === 'ab-flip'
                        ? '(A/B 재생 중)'
                        : ''}
                    </span>
                    <span>{vm.beforeSnapshot.callId}</span>
                  </div>
                  <iframe
                    title="PulseOps Before Preview Only"
                    data-testid="preview-before-iframe"
                    sandbox="allow-scripts"
                    srcDoc={vm.beforePreviewHtml}
                    className="w-full h-[400px] bg-slate-950 border-0"
                  />
                </div>
              ) : (
                <div>
                  {vm.maxRevision > 0 ? (
                    <div className="px-4 py-1 bg-slate-950/90 text-emerald-300 text-[11px] font-mono flex items-center justify-between">
                      <span>
                        AFTER · rev.{vm.afterSnapshot.revision}
                        {vm.compare.replayMode === 'progression'
                          ? ' · REPLAYING'
                          : vm.compare.replayMode === 'ab-flip'
                            ? ' · A/B AFTER'
                            : ''}
                      </span>
                      <span className="truncate max-w-[220px] text-slate-400">
                        {vm.afterSnapshot.summary}
                      </span>
                    </div>
                  ) : null}
                  <iframe
                    title="PulseOps Live Code Preview"
                    data-testid="live-preview-iframe"
                    sandbox="allow-scripts"
                    srcDoc={vm.afterPreviewHtml}
                    className="w-full h-[400px] bg-slate-950 border-0"
                  />
                </div>
              )}
            </div>
          </section>
        </div>

        {/* ZONE 3: Calm Verdict Summary + Execution Activity & Human-First Inspector */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              실행 기록 및 작업 상세
            </h2>
            <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
              <span
                className={`px-2 py-0.5 rounded ${
                  vm.timeline.totalAllowed > 0
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-slate-900 text-slate-500'
                }`}
                data-testid="stat-allowed"
              >
                Allow {vm.timeline.totalAllowed}
              </span>
              <span
                className={`px-2 py-0.5 rounded ${
                  vm.timeline.totalApproved > 0
                    ? 'bg-cyan-500/15 text-cyan-300'
                    : 'bg-slate-900 text-slate-500'
                }`}
                data-testid="stat-approved"
              >
                Approved {vm.timeline.totalApproved}
              </span>
              <span
                className={`px-2 py-0.5 rounded ${
                  vm.timeline.totalDenied > 0
                    ? 'bg-rose-500/15 text-rose-300'
                    : 'bg-slate-900 text-slate-500'
                }`}
                data-testid="stat-denied"
              >
                Denied {vm.timeline.totalDenied}
              </span>
              <span
                className={`px-2 py-0.5 rounded ${
                  vm.timeline.totalBlockedGuard > 0
                    ? 'bg-fuchsia-500/15 text-fuchsia-300'
                    : 'bg-slate-900 text-slate-500'
                }`}
                data-testid="stat-blocked"
              >
                Guard Block {vm.timeline.totalBlockedGuard}
              </span>
              <span
                className={`px-2 py-0.5 rounded ${
                  vm.timeline.totalFailed > 0
                    ? 'bg-red-600/20 text-red-200'
                    : 'bg-slate-900 text-slate-500'
                }`}
                data-testid="stat-failed"
              >
                Failed {vm.timeline.totalFailed}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT: Human-First 200-Call Activity Stream */}
            <div className="lg:col-span-6 min-w-0 rounded-xl border border-slate-800 bg-slate-900/95 overflow-hidden shadow-lg">
              <div className="border-b border-slate-800 bg-slate-950/90 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1">
                  {vm.filterOptions.map((opt) => {
                    const active = vm.ui.timelineFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => actions.setTimelineFilter(opt.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                          active
                            ? 'bg-cyan-500 text-slate-950 font-semibold'
                            : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        {opt.label} ({opt.count})
                      </button>
                    );
                  })}
                </div>
                <span className="font-mono text-xs text-slate-500">
                  {vm.filteredTimelineEntries.length}
                </span>
              </div>

              <div
                ref={timelineScrollerRef}
                data-testid="tool-timeline-list"
                onScroll={(ev) =>
                  setTimelineScrollTop(ev.currentTarget.scrollTop)
                }
                className="tp-scroll relative overflow-y-auto bg-[#090e1a]"
                style={{ height: `${TIMELINE_VIEWPORT_HEIGHT_PX}px` }}
              >
                {totalEntries === 0 ? (
                  <div className="h-full flex items-center justify-center px-6 text-center text-xs text-slate-400">
                    상단 &quot;200 Tool Calls 시작&quot; 또는 &quot;1단계
                    실행&quot;을 누르면 실시간 실행 내역이 표시됩니다.
                  </div>
                ) : (
                  <div
                    className="relative w-full"
                    style={{ height: `${totalTimelineHeight}px` }}
                  >
                    {visibleEntries.map((entry, offset) => {
                      const rowIdx = startIndex + offset;
                      const top = rowIdx * TIMELINE_ROW_HEIGHT_PX;
                      const selected =
                        vm.selectedCallEntry?.callId === entry.callId;
                      const badge =
                        ENTRY_STATUS_BADGE[entry.status] ??
                        ENTRY_STATUS_BADGE.allowed!;
                      return (
                        <button
                          key={entry.callId}
                          type="button"
                          onClick={() =>
                            actions.selectTimelineCall(entry.callId)
                          }
                          className={`absolute left-0 right-0 px-4 py-2 text-left border-b border-slate-800/60 transition-colors flex flex-col justify-center ${
                            badge.rowBorder
                          } ${selected ? 'bg-cyan-500/15' : 'hover:bg-slate-800/40'}`}
                          style={{
                            top: `${top}px`,
                            height: `${TIMELINE_ROW_HEIGHT_PX}px`,
                          }}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-slate-100 truncate">
                              {entry.summary}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono shrink-0 ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3 text-[11px] font-mono text-slate-400 mt-0.5">
                            <span className="truncate">
                              #{String(entry.index).padStart(3, '0')} ·{' '}
                              {entry.targetPath} · {entry.toolName}
                            </span>
                            <span className="shrink-0">
                              {entry.diffBadge ? `${entry.diffBadge} · ` : ''}
                              rev.{entry.revision}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT: Human-First Call Inspector */}
            <div className="lg:col-span-6 min-w-0 rounded-xl border border-slate-800 bg-slate-900/95 overflow-hidden shadow-lg">
              {vm.selectedCallEntry ? (
                <div
                  data-testid="call-output-inspector"
                  className="p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-white">
                        #{vm.selectedCallEntry.index} ·{' '}
                        <span className="text-cyan-300">
                          {vm.selectedCallEntry.targetPath}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          actions.compareSelectedCall(
                            vm.selectedCallEntry!.callId
                          )
                        }
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-amber-200 transition-colors"
                      >
                        🔍 전/후 비교
                      </button>
                    </div>
                    <div className="flex items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-950 p-0.5">
                      {vm.inspectorTabOptions.map((tab) => {
                        const active = vm.ui.inspectorTab === tab.id;
                        return (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => actions.setInspectorTab(tab.id)}
                            className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                              active
                                ? 'bg-cyan-500 text-slate-950 font-semibold'
                                : 'text-slate-300 hover:text-white'
                            }`}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 👤 Human-Readable Output Card (Default) */}
                  {vm.ui.inspectorTab !== 'system' ? (
                    <div
                      data-testid="human-output-panel"
                      className="rounded-xl border border-sky-500/30 bg-sky-950/20 p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-sky-300">
                          👤 사람용 요약
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-500/20 text-sky-100">
                          {vm.selectedCallEntry.humanOutput.verdictLabel}
                        </span>
                      </div>

                      <div className="text-sm font-bold text-white">
                        {vm.selectedCallEntry.humanOutput.actionSummary}
                      </div>

                      <dl className="text-xs text-slate-200 leading-relaxed space-y-1.5">
                        <div>
                          <dt className="inline font-semibold text-sky-300 mr-1.5">
                            결과:
                          </dt>
                          <dd className="inline">
                            {vm.selectedCallEntry.humanOutput.workspaceEffect}
                          </dd>
                        </div>
                        <div>
                          <dt className="inline font-semibold text-sky-300 mr-1.5">
                            근거:
                          </dt>
                          <dd className="inline">
                            {vm.selectedCallEntry.humanOutput.policyExplanation}
                          </dd>
                        </div>
                        {vm.selectedCallEntry.humanOutput.sessionEffect ? (
                          <div className="text-cyan-200">
                            <dt className="inline font-semibold mr-1.5">
                              세션 규칙:
                            </dt>
                            <dd className="inline">
                              {vm.selectedCallEntry.humanOutput.sessionEffect}
                            </dd>
                          </div>
                        ) : null}
                      </dl>
                    </div>
                  ) : null}

                  {/* ⚙️ System Protocol Output Card (On-demand or Split) */}
                  {vm.ui.inspectorTab !== 'human' ? (
                    <div
                      data-testid="system-output-panel"
                      className="rounded-xl border border-slate-800 bg-slate-950/90 p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-amber-300 font-mono">
                          ⚙️ 시스템 프로토콜 상세
                        </span>
                        <span className="px-2 py-0.5 rounded text-[11px] font-mono font-bold bg-slate-800 text-amber-200">
                          {vm.selectedCallEntry.systemOutput.outcomeCode}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-xs text-slate-200 bg-slate-900 rounded-lg p-3 border border-slate-800">
                        <div>
                          <span className="text-slate-400">tool: </span>
                          <span className="text-cyan-300">
                            {vm.selectedCallEntry.systemOutput.toolName}
                          </span>
                        </div>
                        <div>
                          <span className="text-slate-400">tier: </span>
                          {vm.selectedCallEntry.systemOutput.tier}
                        </div>
                        <div>
                          <span className="text-slate-400">source: </span>
                          {vm.selectedCallEntry.systemOutput.policySource}
                        </div>
                        <div>
                          <span className="text-slate-400">rev / ms: </span>r
                          {vm.selectedCallEntry.systemOutput.revision} /{' '}
                          {vm.selectedCallEntry.systemOutput.durationMs}ms
                        </div>
                      </div>

                      {vm.selectedCallEntry.systemOutput.errorCode ? (
                        <div className="rounded-lg bg-rose-950/50 border border-rose-500/40 px-3 py-2 font-mono text-xs text-rose-200">
                          {vm.selectedCallEntry.systemOutput.errorCode}:{' '}
                          {vm.selectedCallEntry.systemOutput.errorMessage}
                        </div>
                      ) : null}

                      {vm.selectedCallEntry.systemOutput
                        .structuredResultJson ? (
                        <details className="text-xs">
                          <summary className="cursor-pointer font-mono text-slate-400 hover:text-white">
                            Structured Tool Result JSON
                          </summary>
                          <pre className="tp-scroll mt-1.5 max-h-32 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-xs text-emerald-200/90 leading-relaxed">
                            {
                              vm.selectedCallEntry.systemOutput
                                .structuredResultJson
                            }
                          </pre>
                        </details>
                      ) : null}

                      {vm.formattedObservationJson ? (
                        <details className="text-xs">
                          <summary className="cursor-pointer font-mono text-slate-400 hover:text-white">
                            Redacted Observation Sink Record
                          </summary>
                          <pre className="tp-scroll mt-1.5 max-h-32 overflow-auto rounded-lg bg-slate-900 p-2.5 font-mono text-xs text-slate-300 leading-relaxed">
                            {vm.formattedObservationJson}
                          </pre>
                        </details>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="h-[404px] flex items-center justify-center p-6 text-center text-xs text-slate-400">
                  실행된 작업을 선택하면 사람용 요약을 먼저 보여드리며, 필요 시
                  상단 탭에서 시스템 프로토콜 JSON을 확인할 수 있습니다.
                </div>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
