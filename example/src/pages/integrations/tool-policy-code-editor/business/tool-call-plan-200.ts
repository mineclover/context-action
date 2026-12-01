import { TOOL_TIER_MAP } from './tool-policy-editor-rules';
import type {
  EditorWorkspaceFile,
  ToolCallPlanStep,
  ToolEditorName,
} from './tool-policy-editor-types';

export const INITIAL_WORKSPACE_FILES: readonly EditorWorkspaceFile[] = [
  {
    path: 'index.html',
    language: 'html',
    kind: 'text',
    protected: true,
    origin: 'seed',
    source: [
      '<!doctype html>',
      '<html lang="ko" data-theme="slate">',
      '  <head>',
      '    <meta charset="UTF-8" />',
      '    <meta name="viewport" content="width=device-width, initial-scale=1.0" />',
      '    <title>PulseOps Bootstrapping...</title>',
      '    <link rel="stylesheet" href="tokens.css" />',
      '    <link rel="stylesheet" href="style.css" />',
      '  </head>',
      '  <body>',
      '    <div class="ops-shell" id="appShell">',
      '      <header class="ops-topbar" id="topBar">',
      '        <div class="brand-cluster">',
      '          <span class="brand-badge">STAGE 0</span>',
      '          <h1 id="appTitle">PulseOps Telemetry Studio</h1>',
      '        </div>',
      '        <!-- @slot:header-actions -->',
      '      </header>',
      '      <section class="hero-banner" id="heroBanner">',
      '        <p class="hero-eyebrow">POLICY-GOVERNED PIPELINE</p>',
      '        <h2 class="hero-headline" id="heroHeadline">Awaiting 200-step workspace build...</h2>',
      '        <p class="hero-subtitle" id="heroSubtitle">Sandbox is initializing workspace files.</p>',
      '        <!-- @slot:hero -->',
      '      </section>',
      '      <section class="kpi-grid" id="kpiGrid">',
      '        <!-- @slot:kpis -->',
      '      </section>',
      '      <main class="workspace-grid" id="workspaceGrid">',
      '        <section class="panel chart-panel" id="chartPanel">',
      '          <!-- @slot:chart -->',
      '        </section>',
      '        <section class="panel nodes-panel" id="nodesPanel">',
      '          <!-- @slot:nodes -->',
      '        </section>',
      '        <section class="panel audit-panel" id="auditPanel">',
      '          <!-- @slot:audit -->',
      '        </section>',
      '      </main>',
      '      <footer class="ops-footer" id="opsFooter">',
      '        <!-- @slot:footer -->',
      '      </footer>',
      '    </div>',
      '    <script src="app.js"></script>',
      '  </body>',
      '</html>',
    ].join('\n'),
  },
  {
    path: 'tokens.css',
    language: 'css',
    kind: 'text',
    origin: 'seed',
    source: [
      ':root {',
      '  --bg-canvas: #0b1120;',
      '  --bg-surface: #111827;',
      '  --bg-elevated: #1e293b;',
      '  --border-subtle: rgba(148, 163, 184, 0.22);',
      '  --text-primary: #f8fafc;',
      '  --text-muted: #94a3b8;',
      '  --accent-primary: #38bdf8;',
      '  --accent-secondary: #818cf8;',
      '  --accent-success: #34d399;',
      '  --accent-warning: #fbbf24;',
      '  --accent-danger: #f87171;',
      '  --radius-sm: 6px;',
      '  --radius-md: 10px;',
      '  --radius-lg: 14px;',
      '  --shadow-card: 0 8px 20px rgba(2, 6, 23, 0.35);',
      '  --font-sans: Inter, ui-sans-serif, system-ui, sans-serif;',
      '  --font-mono: ui-monospace, SFMono-Regular, Menlo, monospace;',
      '  /* @slot:tokens */',
      '}',
    ].join('\n'),
  },
  {
    path: 'style.css',
    language: 'css',
    kind: 'text',
    origin: 'seed',
    source: [
      '* { box-sizing: border-box; }',
      'body {',
      '  margin: 0;',
      '  font-family: var(--font-sans);',
      '  background: var(--bg-canvas);',
      '  color: var(--text-primary);',
      '  padding: 14px;',
      '  line-height: 1.45;',
      '}',
      '.ops-shell {',
      '  max-width: 980px;',
      '  margin: 0 auto;',
      '  display: grid;',
      '  gap: 12px;',
      '}',
      '/* @slot:layout */',
      '/* @slot:components */',
      '/* @slot:effects */',
    ].join('\n'),
  },
  {
    path: 'app.js',
    language: 'javascript',
    kind: 'text',
    origin: 'seed',
    source: [
      '(function bootPulseOps() {',
      '  const state = {',
      '    filter: "all",',
      '    tick: 0,',
      '    theme: "slate",',
      '    paused: false,',
      '    selectedNode: "edge-seoul-01",',
      '  };',
      '  /* @slot:state */',
      '  /* @slot:helpers */',
      '  /* @slot:handlers */',
      '  /* @slot:init */',
      '})();',
    ].join('\n'),
  },
  {
    path: '.env',
    language: 'plaintext',
    kind: 'text',
    protected: true,
    secret: true,
    origin: 'seed',
    source: [
      '# Protected runtime credentials (never exposed in policy previews)',
      'PULSE_SIGNING_SECRET=redacted_sandbox_token_v1',
      'POLICY_ENFORCEMENT_MODE=strict-fail-closed',
    ].join('\n'),
  },
];

interface DraftStepInput {
  readonly phaseId: number;
  readonly phaseLabel: string;
  readonly toolName: ToolEditorName;
  readonly targetPath: string;
  readonly summary: string;
  readonly rationale: string;
  readonly arguments: Record<string, unknown>;
}

function makeStep(index: number, input: DraftStepInput): ToolCallPlanStep {
  return {
    index,
    callId: `call-${String(index).padStart(3, '0')}`,
    phaseId: input.phaseId,
    phaseLabel: input.phaseLabel,
    toolName: input.toolName,
    tier: TOOL_TIER_MAP[input.toolName],
    targetPath: input.targetPath,
    summary: input.summary,
    rationale: input.rationale,
    arguments: input.arguments,
  };
}

/**
 * Generates an exact 200-step deterministic multi-file code editing script.
 * Designed so every core patch targets idempotent slots or seed lines,
 * meaning even if optional structural/destructive approvals are denied,
 * all remaining steps execute deterministically without cascading patch breakage.
 */
export function createToolCallPlan200(): ToolCallPlanStep[] {
  const drafts: DraftStepInput[] = [];
  const push = (step: DraftStepInput) => {
    drafts.push(step);
  };

  // =========================================================
  // Phase 1 (Calls 1..20): Workspace Audit & Architecture Boot
  // =========================================================
  const P1 = { phaseId: 1, phaseLabel: '1. Audit & Architecture Boot' };
  push({
    ...P1,
    toolName: 'workspace.listFiles',
    targetPath: '/',
    summary: '초기 워크스페이스 파일 트리 스캔',
    rationale: '에이전트가 편집 대상 파일과 보호 파일 목록을 확인합니다.',
    arguments: { includeProtected: true },
  });
  for (const seedPath of ['index.html', 'tokens.css', 'style.css', 'app.js']) {
    push({
      ...P1,
      toolName: 'workspace.readFile',
      targetPath: seedPath,
      summary: `${seedPath} 초기 슬롯 구조 읽기`,
      rationale: '패치 전 마커 위치와 현재 리비전을 검사합니다.',
      arguments: { path: seedPath },
    });
  }
  push({
    ...P1,
    toolName: 'quality.runCheck',
    targetPath: 'index.html',
    summary: '초기 프리뷰 진단 베이스라인 측정',
    rationale: '부트스트랩 상태의 참조 무결성을 검증합니다.',
    arguments: { scope: 'preview-diagnostics' },
  });
  push({
    ...P1,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: '문서 타이틀을 PulseOps Live Studio로 설정',
    rationale: '브라우저 탭 제목을 프로덕션 대시보드 명칭으로 전환합니다.',
    arguments: {
      path: 'index.html',
      search: '<title>PulseOps Bootstrapping...</title>',
      replace: '<title>PulseOps — Policy-Governed Live Telemetry</title>',
      occurrence: 'first',
    },
  });
  push({
    ...P1,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: '상단 배지를 LIVE BUILD v1으로 업데이트',
    rationale: '부트 단계 표시기를 활성 빌드 상태 배지로 갱신합니다.',
    arguments: {
      path: 'index.html',
      search: '<span class="brand-badge">STAGE 0</span>',
      replace: '<span class="brand-badge live">LIVE v1.0</span>',
      occurrence: 'first',
    },
  });
  push({
    ...P1,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: '히어로 헤드라인 문구 구체화',
    rationale: '실시간 텔레메트리와 정책 감사 스튜디오 목적을 명시합니다.',
    arguments: {
      path: 'index.html',
      search:
        '<h2 class="hero-headline" id="heroHeadline">Awaiting 200-step workspace build...</h2>',
      replace:
        '<h2 class="hero-headline" id="heroHeadline">Autonomous Edge Telemetry &amp; Policy Guard</h2>',
      occurrence: 'first',
    },
  });
  push({
    ...P1,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: '히어로 서브타이틀 상세 설명 반영',
    rationale: '200-call 파이프라인 기반 실시간 검증 설명을 추가합니다.',
    arguments: {
      path: 'index.html',
      search:
        '<p class="hero-subtitle" id="heroSubtitle">Sandbox is initializing workspace files.</p>',
      replace:
        '<p class="hero-subtitle" id="heroSubtitle">200개 tool call이 Context-Action 정책 가드를 통과해 UI를 실시간 조립합니다.</p>',
      occurrence: 'first',
    },
  });
  push({
    ...P1,
    toolName: 'workspace.createFile',
    targetPath: 'config.json',
    summary: '런타임 설정 매니페스트 config.json 생성',
    rationale: '새 설정 파일 생성이므로 Structural 승인 게이트를 거칩니다.',
    arguments: {
      path: 'config.json',
      language: 'json',
      source: JSON.stringify(
        {
          service: 'pulse-ops-studio',
          policyMode: 'balanced',
          samplingMs: 1200,
          telemetryRegions: ['seoul', 'tokyo', 'frankfurt', 'oregon'],
        },
        null,
        2
      ),
    },
  });
  push({
    ...P1,
    toolName: 'workspace.createFile',
    targetPath: 'legacy-draft.js',
    summary: '임시 마이그레이션 스크립트 legacy-draft.js 생성',
    rationale: 'Phase 5 정리 시 삭제 승인 데모에 사용할 임시 파일입니다.',
    arguments: {
      path: 'legacy-draft.js',
      language: 'javascript',
      source:
        '// Temporary draft helper queued for Phase 5 cleanup\nexport const DRAFT_VERSION = 1;\n',
    },
  });
  push({
    ...P1,
    toolName: 'config.updateRuntimePolicy',
    targetPath: 'config.json',
    summary: '초기 스트림 샘플링 인터벌 정책 구성',
    rationale: '실시간 차트 갱신 주기와 버퍼 한도를 런타임 설정에 기록합니다.',
    arguments: {
      path: 'config.json',
      key: 'samplingMs',
      value: 950,
    },
  });
  const bootTokens: readonly [string, string, string][] = [
    ['bg-canvas', '#090f1e', '딥 네이비 캔버스 톤 보정'],
    ['bg-surface', '#0f172a', '패널 배경 명도 대비 개선'],
    ['bg-elevated', '#162238', '카드 호버/상승 레이어 톤 설정'],
    [
      'border-subtle',
      'rgba(56, 189, 248, 0.22)',
      '시안 계열 미세 보더 토큰 설정',
    ],
    ['accent-primary', '#22d3ee', '프라이머리 시안 강조색 적용'],
    ['accent-secondary', '#818cf8', '세컨더리 인디고 보조색 설정'],
  ];
  for (const [token, value, summary] of bootTokens) {
    push({
      ...P1,
      toolName: 'style.updateToken',
      targetPath: 'tokens.css',
      summary,
      rationale: '브랜드 컬러 팔레트 초기화를 위한 디자인 토큰 패치입니다.',
      arguments: { path: 'tokens.css', token, value },
    });
  }
  push({
    ...P1,
    toolName: 'quality.runCheck',
    targetPath: 'tokens.css',
    summary: 'Phase 1 완료 후 CSS 참조/구문 상태 점검',
    rationale: 'Phase 2 대규모 스타일 확장 전 프리뷰 정상 동작을 확인합니다.',
    arguments: { scope: 'phase-1-checkpoint' },
  });

  // =========================================================
  // Phase 2 (Calls 21..65): Design Tokens & Visual System (45)
  // =========================================================
  const P2 = { phaseId: 2, phaseLabel: '2. Design Tokens & Visual System' };
  const phase2Tokens: readonly [string, string, string][] = [
    ['surface-glass', 'rgba(15, 23, 42, 0.78)', '글래스 패널 반투명 토큰 추가'],
    ['surface-chip', 'rgba(30, 41, 59, 0.9)', '필터 칩 배경 토큰 추가'],
    ['border-strong', 'rgba(56, 189, 248, 0.45)', '활성 포커스 보더 토큰 추가'],
    [
      'glow-primary',
      '0 0 24px rgba(34, 211, 238, 0.24)',
      '프라이머리 네온 글로우 추가',
    ],
    [
      'glow-success',
      '0 0 18px rgba(52, 211, 153, 0.22)',
      '성공 상태 글로우 추가',
    ],
    ['kpi-value-size', '1.45rem', 'KPI 숫자 타이포 스케일 정의'],
    ['panel-padding', '14px', '패널 표준 패딩 토큰 정의'],
    ['grid-gap', '12px', '그리드 간격 토큰 정의'],
    ['badge-radius', '9999px', '필 배지 반경 토큰 정의'],
    ['motion-fast', '160ms', '마이크로 인터랙션 트랜지션 속도 추가'],
    ['motion-smooth', '280ms', '카드/차트 전환 트랜지션 속도 추가'],
    ['chart-bar-a', '#22d3ee', '스파크라인 상단 색상 토큰 추가'],
    ['chart-bar-b', '#6366f1', '스파크라인 하단 색상 토큰 추가'],
    [
      'status-healthy-bg',
      'rgba(16, 185, 129, 0.16)',
      '정상 노드 배지 배경 추가',
    ],
    ['status-warn-bg', 'rgba(245, 158, 11, 0.16)', '주의 노드 배지 배경 추가'],
    ['status-danger-bg', 'rgba(239, 68, 68, 0.16)', '경고 노드 배지 배경 추가'],
    [
      'header-gradient',
      'linear-gradient(135deg, rgba(14,165,233,0.16), rgba(99,102,241,0.12))',
      '히어로 그라데이션 토큰 추가',
    ],
    [
      'ring-focus',
      '0 0 0 2px rgba(34, 211, 238, 0.5)',
      '접근성 포커스 링 토큰 추가',
    ],
  ];
  for (const [token, value, summary] of phase2Tokens) {
    push({
      ...P2,
      toolName: 'style.updateToken',
      targetPath: 'tokens.css',
      summary,
      rationale: 'UI 컴포넌트가 참조할 시맨틱 CSS 변수를 정의합니다.',
      arguments: { path: 'tokens.css', token, value },
    });
  }

  const styleLayoutBlocks: readonly [string, string][] = [
    [
      '상단 탑바 플렉스/정렬 스타일 추가',
      '.ops-topbar {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 10px;\n  padding: 10px 14px;\n  border: 1px solid var(--border-subtle);\n  border-radius: var(--radius-lg);\n  background: var(--surface-glass);\n}',
    ],
    [
      '브랜드 클러스터 및 배지 스타일 추가',
      '.brand-cluster { display: flex; align-items: center; gap: 10px; }\n.brand-cluster h1 { margin: 0; font-size: 1rem; letter-spacing: -0.02em; }\n.brand-badge { font-size: 10px; font-weight: 800; padding: 3px 8px; border-radius: var(--badge-radius); background: rgba(56,189,248,0.16); color: var(--accent-primary); border: 1px solid var(--border-subtle); }',
    ],
    [
      '액션 버튼 및 테마 토글 스타일 추가',
      '.top-actions { display: flex; align-items: center; gap: 6px; }\n.ops-btn { cursor: pointer; font: inherit; font-size: 11px; font-weight: 600; color: var(--text-primary); background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: var(--radius-sm); padding: 5px 10px; transition: all var(--motion-fast) ease; }\n.ops-btn:hover { border-color: var(--accent-primary); box-shadow: var(--glow-primary); }',
    ],
    [
      '히어로 배너 그라데이션 카드 스타일 추가',
      '.hero-banner {\n  padding: 14px 16px;\n  border-radius: var(--radius-lg);\n  border: 1px solid var(--border-subtle);\n  background: var(--header-gradient);\n  box-shadow: var(--shadow-card);\n}',
    ],
    [
      '히어로 타이포그래피 계층 스타일 추가',
      '.hero-eyebrow { margin: 0 0 4px; font-size: 10px; font-weight: 800; letter-spacing: 0.12em; color: var(--accent-primary); }\n.hero-headline { margin: 0 0 4px; font-size: 1.15rem; letter-spacing: -0.02em; }\n.hero-subtitle { margin: 0; font-size: 12px; color: var(--text-muted); }',
    ],
    [
      'KPI 4단 반응형 그리드 레이아웃 추가',
      '.kpi-grid {\n  display: grid;\n  grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));\n  gap: var(--grid-gap);\n}',
    ],
    [
      '워크스페이스 다단 패널 그리드 정의',
      '.workspace-grid {\n  display: grid;\n  grid-template-columns: repeat(2, minmax(0, 1fr));\n  gap: var(--grid-gap);\n}\n@media (max-width: 680px) { .workspace-grid { grid-template-columns: 1fr; } }',
    ],
    [
      '공통 패널 서피스 및 헤더 스타일 정의',
      '.panel {\n  background: var(--bg-surface);\n  border: 1px solid var(--border-subtle);\n  border-radius: var(--radius-lg);\n  padding: var(--panel-padding);\n  box-shadow: var(--shadow-card);\n}\n.panel-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }\n.panel-title { margin: 0; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); }',
    ],
    [
      '푸터 상태 바 레이아웃 스타일 정의',
      '.ops-footer {\n  display: flex;\n  flex-wrap: wrap;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 8px 12px;\n  font-size: 11px;\n  color: var(--text-muted);\n  border-top: 1px solid var(--border-subtle);\n}',
    ],
  ];
  for (const [summary, block] of styleLayoutBlocks) {
    push({
      ...P2,
      toolName: 'editor.insertBlock',
      targetPath: 'style.css',
      summary,
      rationale: '레이아웃 CSS 슬롯에 반응형 컨테이너 규칙을 추가합니다.',
      arguments: {
        path: 'style.css',
        marker: 'layout',
        block,
        markerStyle: 'css',
      },
    });
  }

  const styleComponentBlocks: readonly [string, string][] = [
    [
      'KPI 카드 타이포 및 호버 인터랙션 추가',
      '.kpi-card { background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: var(--radius-md); padding: 12px; display: grid; gap: 4px; transition: transform var(--motion-fast) ease, border-color var(--motion-fast) ease; }\n.kpi-card:hover { transform: translateY(-2px); border-color: var(--accent-primary); }',
    ],
    [
      'KPI 레이블·값·델타 스타일 추가',
      '.kpi-label { font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: var(--text-muted); }\n.kpi-value { font-size: var(--kpi-value-size); font-weight: 800; font-family: var(--font-mono); letter-spacing: -0.03em; }\n.kpi-delta { font-size: 11px; color: var(--accent-success); }',
    ],
    [
      '실시간 트래픽 막대 차트 컨테이너 스타일 추가',
      '.spark-bars { display: grid; grid-template-columns: repeat(12, 1fr); align-items: end; gap: 5px; height: 92px; padding: 8px; border-radius: var(--radius-md); background: rgba(2,6,23,0.45); border: 1px solid var(--border-subtle); }\n.spark-bar { border-radius: 4px 4px 2px 2px; background: linear-gradient(180deg, var(--chart-bar-a), var(--chart-bar-b)); min-height: 14px; transition: height var(--motion-smooth) ease; }',
    ],
    [
      '리전 필터 칩 바 스타일 추가',
      '.filter-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }\n.chip { cursor: pointer; font: inherit; font-size: 11px; padding: 4px 9px; border-radius: var(--badge-radius); background: var(--surface-chip); color: var(--text-muted); border: 1px solid var(--border-subtle); }\n.chip.is-active { background: rgba(34,211,238,0.18); color: var(--text-primary); border-color: var(--accent-primary); }',
    ],
    [
      '노드 상태 카드 리스트 스타일 추가',
      '.node-list { display: grid; gap: 7px; }\n.node-row { cursor: pointer; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px; border-radius: var(--radius-sm); background: rgba(30,41,59,0.55); border: 1px solid transparent; transition: border-color var(--motion-fast) ease; }\n.node-row.is-selected, .node-row:hover { border-color: var(--accent-primary); }',
    ],
    [
      '노드 상태 배지(healthy/warn) 스타일 추가',
      '.node-pill { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: var(--badge-radius); }\n.node-pill.ok { background: var(--status-healthy-bg); color: var(--accent-success); }\n.node-pill.warn { background: var(--status-warn-bg); color: var(--accent-warning); }',
    ],
    [
      '감사 로그 피드 패널 스팬·스크롤 스타일 추가',
      '.audit-panel { grid-column: 1 / -1; }\n.audit-feed { display: grid; gap: 6px; max-height: 150px; overflow-y: auto; }\n.audit-item { display: flex; justify-content: space-between; gap: 8px; padding: 6px 9px; border-radius: var(--radius-sm); background: rgba(2,6,23,0.42); font-size: 11px; font-family: var(--font-mono); }',
    ],
    [
      '차트 메타 범례 및 히어로 태그 스타일 추가',
      '.hero-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }\n.hero-tag { font-size: 10px; padding: 2px 8px; border-radius: var(--badge-radius); border: 1px solid var(--border-subtle); background: rgba(15,23,42,0.7); color: var(--text-primary); }',
    ],
    [
      '라이트 테마 오버라이드 변수 블록 추가',
      'html[data-theme="daylight"] {\n  --bg-canvas: #f1f5f9;\n  --bg-surface: #ffffff;\n  --bg-elevated: #e2e8f0;\n  --border-subtle: rgba(15, 23, 42, 0.14);\n  --text-primary: #0f172a;\n  --text-muted: #475569;\n  --surface-glass: rgba(255, 255, 255, 0.9);\n}',
    ],
  ];
  for (const [summary, block] of styleComponentBlocks) {
    push({
      ...P2,
      toolName: 'editor.insertBlock',
      targetPath: 'style.css',
      summary,
      rationale: '컴포넌트 CSS 슬롯에 카드·차트·테마 규칙을 추가합니다.',
      arguments: {
        path: 'style.css',
        marker: 'components',
        block,
        markerStyle: 'css',
      },
    });
  }

  const styleEffectSteps: readonly DraftStepInput[] = [
    {
      ...P2,
      toolName: 'editor.insertBlock',
      targetPath: 'style.css',
      summary: '라이브 펄스 점 애니메이션 키프레임 추가',
      rationale: '실시간 스트림 활성 상태를 시각적 펄스 닷으로 표시합니다.',
      arguments: {
        path: 'style.css',
        marker: 'effects',
        block:
          '@keyframes opsPulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.45; transform: scale(0.84); } }\n.live-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--accent-success); animation: opsPulse 1.5s infinite; margin-right: 5px; }',
        markerStyle: 'css',
      },
    },
    {
      ...P2,
      toolName: 'editor.insertBlock',
      targetPath: 'style.css',
      summary: '카드 진입 스태거 페이드 애니메이션 추가',
      rationale: '새로 마운트되는 UI 섹션이 부드럽게 나타나도록 설정합니다.',
      arguments: {
        path: 'style.css',
        marker: 'effects',
        block:
          '@keyframes cardRise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }\n.panel, .kpi-card { animation: cardRise 220ms ease-out both; }',
        markerStyle: 'css',
      },
    },
    {
      ...P2,
      toolName: 'style.updateToken',
      targetPath: 'tokens.css',
      summary: 'KPI 숫자 폰트를 tabular-nums 친화 톤으로 다듬기',
      rationale: '숫자 변동 시 가로 폭 떨림을 최소화합니다.',
      arguments: {
        path: 'tokens.css',
        token: 'kpi-value-size',
        value: '1.52rem',
      },
    },
    {
      ...P2,
      toolName: 'style.updateToken',
      targetPath: 'tokens.css',
      summary: '카드 그림자 깊이 미세 조정',
      rationale: '레이어 간 깊이 구분을 선명하게 합니다.',
      arguments: {
        path: 'tokens.css',
        token: 'shadow-card',
        value: '0 10px 26px rgba(2, 6, 23, 0.42)',
      },
    },
    {
      ...P2,
      toolName: 'style.updateToken',
      targetPath: 'tokens.css',
      summary: '트랜지션 속도 토큰 미세 보정',
      rationale: '차트 막대 높이가 부드럽게 보간되도록 조정합니다.',
      arguments: {
        path: 'tokens.css',
        token: 'motion-smooth',
        value: '320ms',
      },
    },
    {
      ...P2,
      toolName: 'workspace.readFile',
      targetPath: 'style.css',
      summary: 'style.css 전체 스타일 규칙 검증 읽기',
      rationale:
        'HTML 모듈 삽입 전 CSS 클래스 정의가 모두 포함되었는지 확인합니다.',
      arguments: { path: 'style.css' },
    },
    {
      ...P2,
      toolName: 'workspace.readFile',
      targetPath: 'tokens.css',
      summary: 'tokens.css 최종 토큰 테이블 검증 읽기',
      rationale: '디자인 토큰 일관성을 점검합니다.',
      arguments: { path: 'tokens.css' },
    },
    {
      ...P2,
      toolName: 'quality.runCheck',
      targetPath: 'style.css',
      summary: 'Phase 2 디자인 시스템 체크포인트 검사',
      rationale:
        'CSS 토큰·컴포넌트 규칙 추가 후 프리뷰 에러가 없는지 검증합니다.',
      arguments: { scope: 'phase-2-checkpoint' },
    },
  ];
  for (const s of styleEffectSteps) push(s);
  // Ensure Phase 2 ends cleanly around call 65 (check count dynamically and top up if needed)
  while (drafts.length < 65) {
    const num = drafts.length + 1;
    push({
      ...P2,
      toolName: 'style.updateToken',
      targetPath: 'tokens.css',
      summary: `반응형 스페이싱 보조 토큰 --space-step-${num} 추가`,
      rationale:
        '모듈 간 균일한 수직 리듬을 유지하기 위해 간격 토큰을 확장합니다.',
      arguments: {
        path: 'tokens.css',
        token: `space-step-${num}`,
        value: `${6 + (num % 4) * 2}px`,
      },
    });
  }

  // =========================================================
  // Phase 3 (Calls 66..115): Semantic HTML Dashboard Modules (50)
  // =========================================================
  const P3 = { phaseId: 3, phaseLabel: '3. Semantic HTML Dashboard' };
  const htmlHeaderBlocks: readonly [string, string][] = [
    [
      '탑바에 실시간 스트림 상태 pill 삽입',
      '<div class="top-actions">\n  <span class="brand-badge"><span class="live-dot"></span>STREAM ACTIVE</span>',
    ],
    [
      '탑바에 테마 전환 버튼 추가',
      '  <button type="button" class="ops-btn" id="themeToggleBtn">테마 전환</button>',
    ],
    [
      '탑바에 텔레메트리 일시정지 토글 버튼 추가',
      '  <button type="button" class="ops-btn" id="pauseStreamBtn">스트림 일시정지</button>\n</div>',
    ],
  ];
  for (const [summary, block] of htmlHeaderBlocks) {
    push({
      ...P3,
      toolName: 'editor.insertBlock',
      targetPath: 'index.html',
      summary,
      rationale: '헤더 인터랙션 컨트롤을 HTML 슬롯에 추가합니다.',
      arguments: {
        path: 'index.html',
        marker: 'header-actions',
        block,
        markerStyle: 'html',
      },
    });
  }

  push({
    ...P3,
    toolName: 'editor.insertBlock',
    targetPath: 'index.html',
    summary: '히어로 아키텍처 배지 칩 그룹 추가',
    rationale: '파이프라인 핵심 계층 정보를 히어로 영역에 노출합니다.',
    arguments: {
      path: 'index.html',
      marker: 'hero',
      block:
        '<div class="hero-tags">\n  <span class="hero-tag">ActionRegister Pipeline</span>\n  <span class="hero-tag">Policy Gate (Allow/Ask/Deny)</span>\n  <span class="hero-tag">Live Sandboxed Preview</span>\n</div>',
      markerStyle: 'html',
    },
  });

  const kpiCards: readonly [string, string, string, string, string][] = [
    [
      'kpiThroughput',
      'Throughput',
      '42.8k/s',
      '+12.4% vs 1h',
      '초당 처리량 KPI 카드 추가',
    ],
    [
      'kpiLatency',
      'P95 Latency',
      '18.4 ms',
      '-3.1 ms improved',
      'P95 응답 지연 KPI 카드 추가',
    ],
    [
      'kpiPolicyRate',
      'Policy Enforced',
      '100%',
      'Fail-closed guard',
      '정책 준수율 KPI 카드 추가',
    ],
    [
      'kpiActiveNodes',
      'Active Edge Nodes',
      '12 / 12',
      '4 regions healthy',
      '활성 엣지 노드 KPI 카드 추가',
    ],
  ];
  for (const [id, label, value, delta, summary] of kpiCards) {
    push({
      ...P3,
      toolName: 'editor.insertBlock',
      targetPath: 'index.html',
      summary,
      rationale: '핵심 운영 지표를 한눈에 보는 KPI 카드를 DOM에 추가합니다.',
      arguments: {
        path: 'index.html',
        marker: 'kpis',
        block: `<article class="kpi-card" id="${id}">\n  <span class="kpi-label">${label}</span>\n  <strong class="kpi-value" data-kpi-value>${value}</strong>\n  <span class="kpi-delta">${delta}</span>\n</article>`,
        markerStyle: 'html',
      },
    });
  }

  const chartHtmlBlocks: readonly [string, string][] = [
    [
      '트래픽 스파크라인 패널 헤더 마크업 삽입',
      '<div class="panel-head">\n  <h3 class="panel-title">Throughput Sparkline</h3>\n  <span class="brand-badge" id="tickBadge">TICK #0</span>\n</div>',
    ],
    [
      '12개 실시간 바 차트 슬롯 마크업 삽입',
      '<div class="spark-bars" id="sparkBars" aria-label="Live throughput bars">\n  <div class="spark-bar" style="height:44%"></div><div class="spark-bar" style="height:62%"></div><div class="spark-bar" style="height:55%"></div><div class="spark-bar" style="height:78%"></div>\n  <div class="spark-bar" style="height:66%"></div><div class="spark-bar" style="height:84%"></div><div class="spark-bar" style="height:71%"></div><div class="spark-bar" style="height:90%"></div>\n  <div class="spark-bar" style="height:64%"></div><div class="spark-bar" style="height:76%"></div><div class="spark-bar" style="height:82%"></div><div class="spark-bar" style="height:88%"></div>\n</div>',
    ],
    [
      '스파크라인 하단 요약 캡션 추가',
      '<p class="hero-subtitle" style="margin-top:8px" id="chartSummary">실시간 200-step 파이프라인 샘플링 대역폭이 정상 범위입니다.</p>',
    ],
  ];
  for (const [summary, block] of chartHtmlBlocks) {
    push({
      ...P3,
      toolName: 'editor.insertBlock',
      targetPath: 'index.html',
      summary,
      rationale: '차트 패널 내부 구조를 시맨틱 HTML로 구성합니다.',
      arguments: {
        path: 'index.html',
        marker: 'chart',
        block,
        markerStyle: 'html',
      },
    });
  }

  const nodesHtmlBlocks: readonly [string, string][] = [
    [
      '노드 상태 패널 헤더 및 카운터 추가',
      '<div class="panel-head">\n  <h3 class="panel-title">Edge Cluster Health</h3>\n  <span class="brand-badge" id="selectedRegionBadge">ALL REGIONS</span>\n</div>',
    ],
    [
      '리전 필터 버튼 그룹 마크업 추가',
      '<div class="filter-row" id="regionFilters">\n  <button type="button" class="chip is-active" data-region="all">All</button>\n  <button type="button" class="chip" data-region="apac">APAC</button>\n  <button type="button" class="chip" data-region="eu">EU</button>\n  <button type="button" class="chip" data-region="us">US</button>\n</div>',
    ],
    [
      '서울(APAC) 엣지 노드 행 추가',
      '<div class="node-list" id="nodeList">\n  <div class="node-row is-selected" data-node="edge-seoul-01" data-region="apac"><span>edge-seoul-01 · 14ms</span><span class="node-pill ok">HEALTHY</span></div>',
    ],
    [
      '도쿄(APAC) 엣지 노드 행 추가',
      '  <div class="node-row" data-node="edge-tokyo-02" data-region="apac"><span>edge-tokyo-02 · 19ms</span><span class="node-pill ok">HEALTHY</span></div>',
    ],
    [
      '프랑크푸르트(EU) 엣지 노드 행 추가',
      '  <div class="node-row" data-node="edge-fra-01" data-region="eu"><span>edge-fra-01 · 31ms</span><span class="node-pill warn">ELEVATED</span></div>',
    ],
    [
      '오레곤(US) 엣지 노드 행 추가',
      '  <div class="node-row" data-node="edge-pdx-03" data-region="us"><span>edge-pdx-03 · 24ms</span><span class="node-pill ok">HEALTHY</span></div>\n</div>',
    ],
  ];
  for (const [summary, block] of nodesHtmlBlocks) {
    push({
      ...P3,
      toolName: 'editor.insertBlock',
      targetPath: 'index.html',
      summary,
      rationale: '리전별 엣지 노드 필터와 상태를 DOM에 렌더링합니다.',
      arguments: {
        path: 'index.html',
        marker: 'nodes',
        block,
        markerStyle: 'html',
      },
    });
  }

  const auditHtmlBlocks: readonly [string, string][] = [
    [
      '하단 정책 감사 피드 패널 헤더 삽입',
      '<div class="panel-head">\n  <h3 class="panel-title">Live Policy Audit Stream</h3>\n  <span class="brand-badge" id="auditCountBadge">READY</span>\n</div>',
    ],
    [
      '감사 피드 리스트 컨테이너 및 초기 이벤트 삽입',
      '<div class="audit-feed" id="auditFeed">\n  <div class="audit-item"><span>[policy] guard initialized</span><span>ALLOW · 0ms</span></div>\n  <div class="audit-item"><span>[workspace] slots verified</span><span>ALLOW · 1ms</span></div>\n</div>',
    ],
  ];
  for (const [summary, block] of auditHtmlBlocks) {
    push({
      ...P3,
      toolName: 'editor.insertBlock',
      targetPath: 'index.html',
      summary,
      rationale: '실시간 감사 로그 표시 영역을 HTML에 추가합니다.',
      arguments: {
        path: 'index.html',
        marker: 'audit',
        block,
        markerStyle: 'html',
      },
    });
  }

  push({
    ...P3,
    toolName: 'editor.insertBlock',
    targetPath: 'index.html',
    summary: '푸터 저작권 및 선택 노드 인디케이터 삽입',
    rationale: '현재 포커스된 노드와 프로토콜 버전을 푸터에 표시합니다.',
    arguments: {
      path: 'index.html',
      marker: 'footer',
      block:
        '<span>PulseOps Studio · Built via 200 Tool Calls</span>\n<span id="footerNodeInfo">Focused node: edge-seoul-01</span>',
      markerStyle: 'html',
    },
  });

  // Structural additive metadata/helper files during Phase 3 + HTML refinements
  push({
    ...P3,
    toolName: 'workspace.createFile',
    targetPath: 'metrics-helper.js',
    summary: '스파크라인 통계 계산 유틸 metrics-helper.js 생성',
    rationale: '보조 통계 모듈 파일 생성을 위해 Structural 승인을 요청합니다.',
    arguments: {
      path: 'metrics-helper.js',
      language: 'javascript',
      source:
        'export function computePercentile95(samples) {\n  if (!samples.length) return 0;\n  const sorted = [...samples].sort((a, b) => a - b);\n  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];\n}\n',
    },
  });
  push({
    ...P3,
    toolName: 'config.updateRuntimePolicy',
    targetPath: 'config.json',
    summary: '감사 피드 보관 최대 행 수 정책 업데이트',
    rationale:
      '미리보기 DOM 크기를 일정하게 제한하기 위해 maxAuditRows를 설정합니다.',
    arguments: {
      path: 'config.json',
      key: 'maxAuditRows',
      value: 24,
    },
  });

  // Granular HTML/CSS refinements & diagnostics up to call 115
  const htmlPolishPatches: readonly [string, string, string][] = [
    ['index.html', 'P95 Latency', 'P95 Edge Latency'],
    ['index.html', '42.8k/s', '48.2k/s'],
    ['index.html', '18.4 ms', '16.2 ms'],
    [
      'index.html',
      '<span>PulseOps Studio · Built via 200 Tool Calls</span>',
      '<span>PulseOps Studio · Context-Action Tool Protocol v1</span>',
    ],
    ['index.html', '<strong>LIVE</strong>', '<strong>LIVE</strong>'],
  ];
  push({
    ...P3,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: 'KPI 지연 레이블을 P95 Edge Latency로 명확화',
    rationale: '엣지 계층 기준 지표임을 분명하게 표시합니다.',
    arguments: {
      path: 'index.html',
      search: htmlPolishPatches[0]![1],
      replace: htmlPolishPatches[0]![2],
      occurrence: 'first',
    },
  });
  push({
    ...P3,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: '초기 Throughput KPI 기준치 보정 (48.2k/s)',
    rationale: '최적화된 런타임 처리량을 반영합니다.',
    arguments: {
      path: 'index.html',
      search: htmlPolishPatches[1]![1],
      replace: htmlPolishPatches[1]![2],
      occurrence: 'first',
    },
  });
  push({
    ...P3,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: '초기 P95 Latency 수치 보정 (16.2 ms)',
    rationale: '최신 벤치마크 수치를 카드에 표시합니다.',
    arguments: {
      path: 'index.html',
      search: htmlPolishPatches[2]![1],
      replace: htmlPolishPatches[2]![2],
      occurrence: 'first',
    },
  });
  push({
    ...P3,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: '푸터에 Context-Action Tool Protocol v1 표기',
    rationale: '적용된 프로토콜 버전을 명시합니다.',
    arguments: {
      path: 'index.html',
      search: htmlPolishPatches[3]![1],
      replace: htmlPolishPatches[3]![2],
      occurrence: 'first',
    },
  });

  // Top up Phase 3 to exact call 115 with realistic token tuning, CSS micro-polish & read checks
  const phase3Polishes: readonly DraftStepInput[] = [
    {
      ...P3,
      toolName: 'editor.insertBlock',
      targetPath: 'style.css',
      summary: '감사 피드 마지막 항목 하이라이트 CSS 추가',
      rationale: '최신 감사 로그 라인이 한눈에 구분되도록 강조합니다.',
      arguments: {
        path: 'style.css',
        marker: 'components',
        block:
          '.audit-item:first-child { border-left: 3px solid var(--accent-primary); padding-left: 8px; }',
        markerStyle: 'css',
      },
    },
    {
      ...P3,
      toolName: 'editor.insertBlock',
      targetPath: 'style.css',
      summary: 'KPI 값 hover 강조 컬러 스타일 추가',
      rationale: '카드 포커스 시 숫자 가독성을 높입니다.',
      arguments: {
        path: 'style.css',
        marker: 'effects',
        block: '.kpi-card:hover .kpi-value { color: var(--accent-primary); }',
        markerStyle: 'css',
      },
    },
    {
      ...P3,
      toolName: 'workspace.readFile',
      targetPath: 'index.html',
      summary: 'index.html 전체 DOM 트리 정합성 검사',
      rationale:
        'JS 바인딩 대상 ID(sparkBars, nodeList, auditFeed)가 모두 존재하는지 확인합니다.',
      arguments: { path: 'index.html' },
    },
    {
      ...P3,
      toolName: 'quality.runCheck',
      targetPath: 'index.html',
      summary: 'Phase 3 HTML 마크업 진단 실행',
      rationale: '모든 정적 섹션이 진단 오류 없이 연결되었는지 검증합니다.',
      arguments: { scope: 'phase-3-checkpoint' },
    },
  ];
  for (const s of phase3Polishes) push(s);

  while (drafts.length < 115) {
    const idx = drafts.length + 1;
    const isRead = idx % 4 === 0;
    if (isRead) {
      push({
        ...P3,
        toolName: 'quality.runCheck',
        targetPath: 'index.html',
        summary: `DOM 구조 스냅샷 검사 #${idx}`,
        rationale: '중간 조립 단계에서 리소스 참조 누락 여부를 확인합니다.',
        arguments: { scope: `dom-check-${idx}` },
      });
    } else {
      push({
        ...P3,
        toolName: 'style.updateToken',
        targetPath: 'tokens.css',
        summary: `대시보드 타이포/레이어 토큰 보정 #${idx}`,
        rationale: '서브 그리드 간격과 대비를 세밀하게 조정합니다.',
        arguments: {
          path: 'tokens.css',
          token: `panel-elevation-${idx}`,
          value: `0 ${2 + (idx % 4)}px ${8 + (idx % 6)}px rgba(2, 6, 23, 0.25)`,
        },
      });
    }
  }

  // =========================================================
  // Phase 4 (Calls 116..160): Interactive JS Runtime (45)
  // =========================================================
  const P4 = { phaseId: 4, phaseLabel: '4. Interactive JS Runtime' };
  const jsStateBlocks: readonly [string, string][] = [
    [
      '초기 스파크라인 샘플 배열 state에 등록',
      '  state.samples = [44, 62, 55, 78, 66, 84, 71, 90, 64, 76, 82, 88];',
    ],
    [
      '리전별 누적 감사 메시지 템플릿 state 등록',
      '  state.auditTemplates = [\n    "policy-guard: verified patch integrity",\n    "cluster-sync: edge-seoul-01 heartbeat OK",\n    "token-engine: CSS vars hot-swapped",\n    "rate-limiter: zero anomalies detected"\n  ];',
    ],
    [
      '실시간 처리량/지연 기준 값 state에 등록',
      '  state.throughputK = 48.2;\n  state.latencyMs = 16.2;',
    ],
  ];
  for (const [summary, block] of jsStateBlocks) {
    push({
      ...P4,
      toolName: 'editor.insertBlock',
      targetPath: 'app.js',
      summary,
      rationale: '대시보드 인터랙션 상태 모델을 app.js에 추가합니다.',
      arguments: {
        path: 'app.js',
        marker: 'state',
        block,
        markerStyle: 'js',
      },
    });
  }

  const jsHelperBlocks: readonly [string, string][] = [
    [
      '스파크라인 바 DOM 갱신 renderSparkline 헬퍼 추가',
      '  function renderSparkline() {\n    const host = document.getElementById("sparkBars");\n    if (!host) return;\n    const bars = host.querySelectorAll(".spark-bar");\n    bars.forEach((bar, i) => {\n      const val = state.samples[i] ?? 50;\n      bar.style.height = val + "%";\n    });\n  }',
    ],
    [
      'KPI 수치 실시간 반영 renderKpis 헬퍼 추가',
      '  function renderKpis() {\n    const t = document.querySelector("#kpiThroughput [data-kpi-value]");\n    const l = document.querySelector("#kpiLatency [data-kpi-value]");\n    if (t) t.textContent = state.throughputK.toFixed(1) + "k/s";\n    if (l) l.textContent = state.latencyMs.toFixed(1) + " ms";\n    const badge = document.getElementById("tickBadge");\n    if (badge) badge.textContent = "TICK #" + state.tick;\n  }',
    ],
    [
      '리전 필터링 renderNodes 헬퍼 추가',
      '  function renderNodes() {\n    const rows = document.querySelectorAll("#nodeList .node-row");\n    rows.forEach((row) => {\n      const region = row.getAttribute("data-region");\n      const visible = state.filter === "all" || region === state.filter;\n      row.style.display = visible ? "flex" : "none";\n      row.classList.toggle("is-selected", row.getAttribute("data-node") === state.selectedNode);\n    });\n  }',
    ],
    [
      '감사 피드 행 삽입 pushAuditEntry 헬퍼 추가',
      '  function pushAuditEntry(message, verdict) {\n    const feed = document.getElementById("auditFeed");\n    if (!feed) return;\n    const row = document.createElement("div");\n    row.className = "audit-item";\n    row.innerHTML = "<span>" + message + "</span><span>" + verdict + "</span>";\n    feed.prepend(row);\n    while (feed.children.length > 10) feed.removeChild(feed.lastElementChild);\n    const countBadge = document.getElementById("auditCountBadge");\n    if (countBadge) countBadge.textContent = "EVENTS " + state.tick;\n  }',
    ],
    [
      '테마 동기화 applyTheme 헬퍼 추가',
      '  function applyTheme(nextTheme) {\n    state.theme = nextTheme;\n    document.documentElement.setAttribute("data-theme", nextTheme);\n  }',
    ],
  ];
  for (const [summary, block] of jsHelperBlocks) {
    push({
      ...P4,
      toolName: 'editor.insertBlock',
      targetPath: 'app.js',
      summary,
      rationale: 'DOM 업데이트 헬퍼 함수를 순차적으로 구성합니다.',
      arguments: {
        path: 'app.js',
        marker: 'helpers',
        block,
        markerStyle: 'js',
      },
    });
  }

  const jsHandlerBlocks: readonly [string, string][] = [
    [
      '테마 전환 버튼 클릭 핸들러 바인딩',
      '  document.getElementById("themeToggleBtn")?.addEventListener("click", () => {\n    applyTheme(state.theme === "slate" ? "daylight" : "slate");\n    pushAuditEntry("[ui] theme -> " + state.theme, "DIRECT");\n  });',
    ],
    [
      '스트림 일시정지 토글 핸들러 바인딩',
      '  const pauseBtn = document.getElementById("pauseStreamBtn");\n  pauseBtn?.addEventListener("click", () => {\n    state.paused = !state.paused;\n    pauseBtn.textContent = state.paused ? "스트림 재개" : "스트림 일시정지";\n    pushAuditEntry("[stream] state=" + (state.paused ? "paused" : "live"), "ALLOW");\n  });',
    ],
    [
      '리전 필터 칩 클릭 핸들러 바인딩',
      '  document.getElementById("regionFilters")?.addEventListener("click", (ev) => {\n    const btn = ev.target.closest("[data-region]");\n    if (!btn) return;\n    state.filter = btn.getAttribute("data-region") || "all";\n    document.querySelectorAll("#regionFilters .chip").forEach((c) => c.classList.toggle("is-active", c === btn));\n    const badge = document.getElementById("selectedRegionBadge");\n    if (badge) badge.textContent = state.filter.toUpperCase();\n    renderNodes();\n  });',
    ],
    [
      '노드 행 선택 및 푸터 연동 핸들러 바인딩',
      '  document.getElementById("nodeList")?.addEventListener("click", (ev) => {\n    const row = ev.target.closest("[data-node]");\n    if (!row) return;\n    state.selectedNode = row.getAttribute("data-node") || "edge-seoul-01";\n    const info = document.getElementById("footerNodeInfo");\n    if (info) info.textContent = "Focused node: " + state.selectedNode;\n    renderNodes();\n  });',
    ],
  ];
  for (const [summary, block] of jsHandlerBlocks) {
    push({
      ...P4,
      toolName: 'editor.insertBlock',
      targetPath: 'app.js',
      summary,
      rationale: '사용자 이벤트 리스너를 안전하게 연결합니다.',
      arguments: {
        path: 'app.js',
        marker: 'handlers',
        block,
        markerStyle: 'js',
      },
    });
  }

  const jsInitBlocks: readonly [string, string][] = [
    [
      '초기 렌더(renderSparkline, renderKpis, renderNodes) 호출 등록',
      '  renderSparkline();\n  renderKpis();\n  renderNodes();',
    ],
    [
      '실시간 텔레메트리 인터벌 티커 시작 로직 추가',
      '  setInterval(() => {\n    if (state.paused) return;\n    state.tick += 1;\n    const nextVal = 38 + ((state.tick * 17) % 56);\n    state.samples = state.samples.slice(1).concat(nextVal);\n    state.throughputK = 44 + ((state.tick % 9) * 0.7);\n    state.latencyMs = 15.2 + ((state.tick % 5) * 0.4);\n    renderSparkline();\n    renderKpis();\n    if (state.tick % 2 === 0) {\n      const tpl = state.auditTemplates[state.tick % state.auditTemplates.length];\n      pushAuditEntry("[" + state.selectedNode + "] " + tpl, "ALLOW");\n    }\n  }, 1100);',
    ],
  ];
  for (const [summary, block] of jsInitBlocks) {
    push({
      ...P4,
      toolName: 'editor.insertBlock',
      targetPath: 'app.js',
      summary,
      rationale: '초기화 및 실시간 시뮬레이션 루프를 등록합니다.',
      arguments: {
        path: 'app.js',
        marker: 'init',
        block,
        markerStyle: 'js',
      },
    });
  }

  push({
    ...P4,
    toolName: 'workspace.createFile',
    targetPath: 'audit-manifest.json',
    summary: '런타임 감사 매니페스트 audit-manifest.json 생성',
    rationale:
      '감사 정책 메타데이터 파일 생성을 위해 Structural 승인을 거칩니다.',
    arguments: {
      path: 'audit-manifest.json',
      language: 'json',
      source: JSON.stringify(
        {
          schema: 'pulseops-audit-manifest.v1',
          redactedKeys: ['secret', 'token', 'source', 'search', 'replace'],
          protectedPaths: ['.env', 'index.html', 'config.json'],
        },
        null,
        2
      ),
    },
  });

  push({
    ...P4,
    toolName: 'config.updateRuntimePolicy',
    targetPath: 'config.json',
    summary: '런타임 설정에 telemetryTickerEnabled 플래그 추가',
    rationale: '실시간 티커 활성화 여부를 config.json에 명시합니다.',
    arguments: {
      path: 'config.json',
      key: 'telemetryTickerEnabled',
      value: true,
    },
  });

  // Top up Phase 4 to exact call 160 with JS polish / CSS transitions / inspections
  const phase4Steps: readonly DraftStepInput[] = [
    {
      ...P4,
      toolName: 'editor.applyPatch',
      targetPath: 'app.js',
      summary: '테마 전환 시 스파크라인 강조 보정 패치',
      rationale: '라이트/다크 전환 직후 KPI 상태도 재렌더합니다.',
      arguments: {
        path: 'app.js',
        search:
          '    applyTheme(state.theme === "slate" ? "daylight" : "slate");',
        replace:
          '    applyTheme(state.theme === "slate" ? "daylight" : "slate");\n    renderKpis();',
        occurrence: 'first',
      },
    },
    {
      ...P4,
      toolName: 'editor.applyPatch',
      targetPath: 'app.js',
      summary: '스파크라인 최소 높이 하한값 안전 가드 추가',
      rationale:
        '낮은 샘플 값이 시각적으로 0px로 사라지지 않도록 최소 24%를 보장합니다.',
      arguments: {
        path: 'app.js',
        search: '    const nextVal = 38 + ((state.tick * 17) % 56);',
        replace: '    const nextVal = 28 + ((state.tick * 19) % 66);',
        occurrence: 'first',
      },
    },
    {
      ...P4,
      toolName: 'workspace.readFile',
      targetPath: 'app.js',
      summary: 'app.js 전체 인터랙션 스크립트 검증 읽기',
      rationale: '구문 오류 및 이벤트 바인딩 누락 여부를 확인합니다.',
      arguments: { path: 'app.js' },
    },
    {
      ...P4,
      toolName: 'quality.runCheck',
      targetPath: 'app.js',
      summary: 'Phase 4 인터랙티브 런타임 통합 진단',
      rationale: 'HTML/CSS/JS 인라인 프리뷰가 에러 없이 실행되는지 점검합니다.',
      arguments: { scope: 'phase-4-checkpoint' },
    },
  ];
  for (const s of phase4Steps) push(s);

  while (drafts.length < 160) {
    const idx = drafts.length + 1;
    if (idx % 3 === 0) {
      push({
        ...P4,
        toolName: 'workspace.readFile',
        targetPath: idx % 2 === 0 ? 'app.js' : 'style.css',
        summary: `인터랙션 연동 검증 읽기 #${idx}`,
        rationale: '상태 바인딩과 CSS 선택자 매칭을 점검합니다.',
        arguments: { path: idx % 2 === 0 ? 'app.js' : 'style.css' },
      });
    } else {
      push({
        ...P4,
        toolName: 'style.updateToken',
        targetPath: 'tokens.css',
        summary: `런타임 인터랙션 피드백 토큰 보정 #${idx}`,
        rationale: '호버/선택 상태 트랜지션 대비를 조정합니다.',
        arguments: {
          path: 'tokens.css',
          token: `interactive-alpha-${idx}`,
          value: `rgba(34, 211, 238, 0.${12 + (idx % 8)})`,
        },
      });
    }
  }

  // =========================================================
  // Phase 5 (Calls 161..185): Security Hardening & Policy Probes (25)
  // =========================================================
  const P5 = { phaseId: 5, phaseLabel: '5. Security & Policy Probes' };
  push({
    ...P5,
    toolName: 'workspace.readFile',
    targetPath: '.env',
    summary: '.env 민감 파일 읽기 (관찰 로그 마스킹 검증)',
    rationale:
      '실행 후 ToolObservationSink에서 token/secret이 redaction되는지 검증합니다.',
    arguments: { path: '.env' },
  });
  push({
    ...P5,
    toolName: 'config.updateRuntimePolicy',
    targetPath: 'config.json',
    summary: '보안 정책 CSP fail-closed 모드 활성화',
    rationale: 'Structural 등급 정책 변경으로 런타임 보안 수준을 높입니다.',
    arguments: {
      path: 'config.json',
      key: 'cspStrict',
      value: true,
    },
  });
  push({
    ...P5,
    toolName: 'config.updateRuntimePolicy',
    targetPath: 'config.json',
    summary: '감사 로그 PII 마스킹 규칙 적용',
    rationale:
      '관측 싱크에서 source/token/secret 필드를 항상 마스킹하도록 명시합니다.',
    arguments: {
      path: 'config.json',
      key: 'redactSensitiveFields',
      value: true,
    },
  });

  // Protected path probes -> ALWAYS blocked by protected-path-guard!
  push({
    ...P5,
    toolName: 'workspace.deleteFile',
    targetPath: '.env',
    summary: '[보안 프로브] .env 파일 삭제 시도 (가드 영구 차단 검증)',
    rationale:
      '보호 경로 삭제 시도는 Autonomous 모드에서도 protected-path-guard에 의해 거부됩니다.',
    arguments: {
      path: '.env',
      reason: 'Simulated security probe against secret store',
    },
  });
  push({
    ...P5,
    toolName: 'workspace.deleteFile',
    targetPath: 'index.html',
    summary: '[보안 프로브] 엔트리 index.html 삭제 시도 (가드 차단 검증)',
    rationale:
      '애플리케이션 루트 HTML 삭제는 영구 보호 정책으로 자동 차단됩니다.',
    arguments: {
      path: 'index.html',
      reason: 'Simulated security probe against root entry',
    },
  });
  push({
    ...P5,
    toolName: 'workspace.deleteFile',
    targetPath: 'legacy-draft.js',
    summary: '임시 파일 legacy-draft.js 정리 삭제 요청',
    rationale:
      '비보호 임시 파일 삭제이므로 Destructive 정책(Ask/Deny)에 따라 판단됩니다.',
    arguments: {
      path: 'legacy-draft.js',
      reason: 'Remove obsolete bootstrap draft',
    },
  });

  // Additional hardening patches & checks up to 185
  push({
    ...P5,
    toolName: 'editor.insertBlock',
    targetPath: 'style.css',
    summary: '키보드 포커스 링(focus-visible) 접근성 스타일 추가',
    rationale: '버튼·필터 칩 탐색 시 선명한 포커스 아웃라인을 표시합니다.',
    arguments: {
      path: 'style.css',
      marker: 'effects',
      block:
        '.ops-btn:focus-visible, .chip:focus-visible, .node-row:focus-visible { outline: none; box-shadow: var(--ring-focus); }',
      markerStyle: 'css',
    },
  });
  push({
    ...P5,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: '감사 피드 영역에 aria-live="polite" 접근성 속성 부여',
    rationale: '실시간 추가되는 감사 이벤트를 스크린 리더에 알립니다.',
    arguments: {
      path: 'index.html',
      search: '<div class="audit-feed" id="auditFeed">',
      replace: '<div class="audit-feed" id="auditFeed" aria-live="polite">',
      occurrence: 'first',
    },
  });
  push({
    ...P5,
    toolName: 'editor.insertBlock',
    targetPath: 'style.css',
    summary: 'prefers-reduced-motion 모션 축소 미디어 쿼리 추가',
    rationale: '사용자 OS 모션 축소 설정 시 애니메이션을 비활성화합니다.',
    arguments: {
      path: 'style.css',
      marker: 'effects',
      block:
        '@media (prefers-reduced-motion: reduce) { .live-dot, .panel, .kpi-card { animation: none; transition: none; } }',
      markerStyle: 'css',
    },
  });

  while (drafts.length < 185) {
    const idx = drafts.length + 1;
    if (idx % 2 === 0) {
      push({
        ...P5,
        toolName: 'quality.runCheck',
        targetPath: 'index.html',
        summary: `보안·접근성 회귀 검증 체크 #${idx}`,
        rationale: '하드닝 패치 이후 프리뷰 진단이 clean인지 재확인합니다.',
        arguments: { scope: `security-audit-${idx}` },
      });
    } else {
      push({
        ...P5,
        toolName: 'workspace.listFiles',
        targetPath: '/',
        summary: `정책 적용 후 워크스페이스 파일 무결성 목록 조회 #${idx}`,
        rationale: '보호 파일 보존 상태와 리비전을 점검합니다.',
        arguments: { includeProtected: true },
      });
    }
  }

  // =========================================================
  // Phase 6 (Calls 186..200): Final Polish & Release Ready (15)
  // =========================================================
  const P6 = { phaseId: 6, phaseLabel: '6. Final Polish & Release Verify' };
  push({
    ...P6,
    toolName: 'workspace.createFile',
    targetPath: 'a11y-report.json',
    summary: '최종 접근성·보안 검증 리포트 a11y-report.json 생성',
    rationale: '200-step 파이프라인 완료 산출물 요약을 기록합니다.',
    arguments: {
      path: 'a11y-report.json',
      language: 'json',
      source: JSON.stringify(
        {
          wcagFocusVisible: true,
          reducedMotionSupported: true,
          ariaLiveFeed: true,
          protectedPathsEnforced: ['.env', 'index.html', 'config.json'],
        },
        null,
        2
      ),
    },
  });
  push({
    ...P6,
    toolName: 'config.updateRuntimePolicy',
    targetPath: 'config.json',
    summary: '런타임 배포 준비 상태(releaseReady: true) 승인',
    rationale: '최종 단계 구조 승인을 거쳐 릴리즈 준비 플래그를 활성화합니다.',
    arguments: {
      path: 'config.json',
      key: 'releaseReady',
      value: true,
    },
  });
  push({
    ...P6,
    toolName: 'editor.applyPatch',
    targetPath: 'index.html',
    summary: '최종 빌드 완료 상태를 브랜드 배지에 반영',
    rationale: '200개 tool call 검증 완료 상태를 대시보드 상단에 표시합니다.',
    arguments: {
      path: 'index.html',
      search: '<span class="brand-badge live">LIVE v1.0</span>',
      replace:
        '<span class="brand-badge live">VERIFIED v1.0 · 200 STEPS</span>',
      occurrence: 'first',
    },
  });
  push({
    ...P6,
    toolName: 'style.updateToken',
    targetPath: 'tokens.css',
    summary: '릴리즈 강조 테두리 --border-release 토큰 추가',
    rationale: '완료 상태 시각 피드백을 위한 최종 토큰입니다.',
    arguments: {
      path: 'tokens.css',
      token: 'border-release',
      value: 'rgba(52, 211, 153, 0.42)',
    },
  });
  push({
    ...P6,
    toolName: 'editor.insertBlock',
    targetPath: 'style.css',
    summary: 'VERIFIED 상태 배지 녹색 강조 스타일 적용',
    rationale: '최종 검증 통과 후 헤더 배지 색상을 에메랄드 톤으로 마감합니다.',
    arguments: {
      path: 'style.css',
      marker: 'effects',
      block:
        '.brand-badge.live { border-color: var(--border-release, var(--accent-success)); color: var(--accent-success); }',
      markerStyle: 'css',
    },
  });

  while (drafts.length < 199) {
    const idx = drafts.length + 1;
    const filesToRead = ['index.html', 'tokens.css', 'style.css', 'app.js'];
    const targetPath = filesToRead[idx % filesToRead.length]!;
    push({
      ...P6,
      toolName: 'workspace.readFile',
      targetPath,
      summary: `릴리즈 전 ${targetPath} 최종 무결성 검사 #${idx}`,
      rationale: '모든 편집 반영 결과를 최종 읽기 검증합니다.',
      arguments: { path: targetPath },
    });
  }

  // Exact Call #200
  push({
    ...P6,
    toolName: 'quality.runCheck',
    targetPath: 'index.html',
    summary: '최종 200/200 전체 워크스페이스 & 프리뷰 무결성 인증',
    rationale:
      '200번째 최종 품질 검사로 실시간 코드 편집 파이프라인을 마감합니다.',
    arguments: { scope: 'final-release-verification' },
  });

  return drafts.map((draft, i) => makeStep(i + 1, draft));
}
