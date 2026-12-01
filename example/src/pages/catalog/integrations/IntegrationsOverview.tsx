import { Link } from 'react-router-dom';

export default function IntegrationsOverview() {
  return (
    <div className="catalog-overview p-8 max-w-4xl mx-auto">
      <div className="mb-8">
        <h1 className="text-4xl font-bold mb-4">🧩 Integrations</h1>
        <p className="text-xl text-gray-700 mb-6">
          실제 애플리케이션 구현 사례와 복잡한 통합 패턴을 학습합니다.
        </p>
      </div>

      <div className="learning-path bg-green-50 p-6 rounded-lg mb-8">
        <h2 className="text-2xl font-semibold mb-4">🚀 실무 적용 경로</h2>
        <ol className="space-y-3">
          <li className="flex items-center">
            <span className="bg-green-500 text-white rounded-full w-8 h-8 flex items-center justify-center mr-3 font-semibold">
              1
            </span>
            <div>
              <Link
                to="/integrations/business/chat"
                className="text-green-600 hover:text-green-800 font-medium text-lg"
              >
                Chat Application
              </Link>
              <p className="text-gray-600">
                실제 비즈니스 로직이 적용된 애플리케이션
              </p>
            </div>
          </li>
        </ol>
      </div>

      <div className="categories grid md:grid-cols-2 gap-6">
        <div className="category-card bg-white border border-violet-200 p-6 rounded-lg shadow-sm md:col-span-2">
          <div className="inline-flex rounded-md border border-violet-200 bg-violet-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-violet-800">
            Accessibility state boundary
          </div>
          <h3 className="text-xl font-semibold text-slate-900 mb-3 mt-3">
            🗓️ React Aria Table + Calendar Reference
          </h3>
          <p className="text-sm text-slate-700 mb-4">
            React Aria가 키보드, 포커스, 컬렉션 동작을 맡고 Context-Action이
            선택·정렬·일정 확정 같은 도메인 action을 기록하는 레퍼런스입니다.
          </p>
          <Link
            to="/integrations/react-aria-reference"
            className="inline-flex items-center rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800"
          >
            Reference 열기 →
          </Link>
        </div>

        <div className="category-card bg-white border border-indigo-200 p-6 rounded-lg shadow-sm md:col-span-2">
          <div className="inline-flex rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-indigo-800">
            React v5 + Interactions v0.1
          </div>
          <h3 className="text-xl font-semibold text-slate-900 mb-3 mt-3">
            🎛️ Headless UI Primitives &amp; Dual-Lane Interactions
          </h3>
          <p className="text-sm text-slate-700 mb-4">
            <code>createScopedContext</code>, <code>useRovingFocus</code>,{' '}
            <code>useDismissLayer</code>, <code>usePointerGesture</code>,{' '}
            <code>useRefCollection</code>, <code>useControlledStoreSync</code>와
            Dual-Lane(<code>fast</code> / <code>orchestrated</code>)
            파이프라인을 실시간으로 체험합니다.
          </p>
          <Link
            to="/integrations/headless-interactions"
            className="inline-flex items-center rounded-md bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800"
          >
            Headless Interactions 열기 →
          </Link>
        </div>

        <div className="category-card bg-white border border-sky-200 p-6 rounded-lg shadow-sm md:col-span-2">
          <div className="inline-flex rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-sky-800">
            Resilient Streaming + Optimistic UI
          </div>
          <h3 className="text-xl font-semibold text-slate-900 mb-3 mt-3">
            ⚡ Chunk-Stream × Context-Action AI Chat
          </h3>
          <p className="text-sm text-slate-700 mb-4">
            낙관적 UI 턴(롤백/재시도), <code>useActionGuard</code> 중복 전송
            차단, <code>Intl.Segmenter</code> 그래핌 타이핑 애니메이션,{' '}
            <code>Last-Event-ID</code> 재개 및{' '}
            <code>@context-action/tool-protocol</code> 승인 카드를 결합한
            스트리밍 챗봇 데모입니다.
          </p>
          <Link
            to="/integrations/chunk-stream-chat"
            className="inline-flex items-center rounded-md bg-sky-700 px-4 py-2 text-sm font-medium text-white hover:bg-sky-800"
          >
            Chunk-Stream AI Chat 열기 →
          </Link>
        </div>

        <div className="category-card bg-white border border-amber-200 p-6 rounded-lg shadow-sm md:col-span-2">
          <div className="inline-flex rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-amber-800">
            200-Call Tool Policy + Live Diff
          </div>
          <h3 className="text-xl font-semibold text-slate-900 mb-3 mt-3">
            🛡️ Policy-Governed Live Code Editor (200 Tool Calls)
          </h3>
          <p className="text-sm text-slate-700 mb-4">
            <code>ActionRegister</code>, <code>createActionSchema</code>,{' '}
            <code>createToolApprovalQueue</code>,{' '}
            <code>ToolObservationSink</code>와{' '}
            <code>@context-action/live-code-editor</code> 미리보기를 결합해
            200개 도구 호출의 실시간 코드 편집·승인·차단을 재현하는 통합
            데모입니다.
          </p>
          <Link
            to="/integrations/tool-policy-code-editor"
            className="inline-flex items-center rounded-md bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800"
          >
            Tool Policy Code Editor 열기 →
          </Link>
        </div>

        <div className="category-card bg-white border border-emerald-200 p-6 rounded-lg shadow-sm md:col-span-2">
          <div className="inline-flex rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.14em] text-emerald-800">
            OpenAI OAuth (SIWC / Proxy) + Embedded WebMCP
          </div>
          <h3 className="text-xl font-semibold text-slate-900 mb-3 mt-3">
            🔐 OpenAI OAuth × Embedded WebMCP Live HTML Studio
          </h3>
          <p className="text-sm text-slate-700 mb-4">
            <code>EvanZhouDev/openai-oauth</code> 로컬 프록시와{' '}
            <code>Sign in with ChatGPT (OAuth 2.0 PKCE S256)</code> 인증을 통해
            브라우저 안에서 실시간 HTML을 작성하고,{' '}
            <code>@context-action/webmcp</code> 내장 도구 및 샌드박스 iframe
            브릿지로 DOM을 즉시 제어하는 통합 스튜디오입니다.
          </p>
          <Link
            to="/integrations/openai-oauth-html-studio"
            className="inline-flex items-center rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
          >
            OpenAI OAuth HTML Studio 열기 →
          </Link>
        </div>

        <div className="category-card bg-indigo-50 border border-indigo-200 p-6 rounded-lg shadow-sm md:col-span-2">
          <h3 className="text-xl font-semibold mb-4">
            🧩 MCP / Function Calling Catalog
          </h3>
          <p className="text-sm text-gray-700 mb-4">
            MCP 도구 발견, 모델 function calling, ToolContext 실행 체인을
            명령문과 예상 호출 순서로 검증하는 전용 레퍼런스입니다.
          </p>
          <Link
            to="/catalog/integrations/mcp-function-calling"
            className="inline-flex items-center rounded-full bg-indigo-700 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-800"
          >
            카탈로그 열기 →
          </Link>
        </div>

        <div className="category-card bg-white border border-gray-200 p-6 rounded-lg shadow-sm">
          <h3 className="text-xl font-semibold mb-4">
            🏢 Business Applications
          </h3>
          <p className="text-sm text-gray-600 mb-4">
            실제 비즈니스 시나리오에서 사용할 수 있는 완성된 애플리케이션들
          </p>
          <ul className="space-y-2">
            <li>
              <Link
                to="/integrations/business/chat"
                className="text-green-600 hover:underline"
              >
                💬 Chat Application
              </Link>
              <span className="text-xs text-gray-500 ml-2">
                Real-time Communication
              </span>
            </li>
          </ul>
        </div>

        <div className="category-card bg-white border border-gray-200 p-6 rounded-lg shadow-sm">
          <h3 className="text-xl font-semibold mb-4">
            🔬 Advanced &amp; Ecosystem Examples
          </h3>
          <p className="text-sm text-gray-600 mb-4">
            액션 생명주기, 웹 컴포넌트 브릿지, XState/WebMCP/AI SDK 어댑터
            구현들
          </p>
          <ul className="space-y-2">
            <li>
              <Link
                to="/integrations/action-lifecycle"
                className="text-green-600 hover:underline"
              >
                ⚙️ Action Lifecycle Workbench
              </Link>
              <span className="text-xs text-gray-500 ml-2">4-Role Hooks</span>
            </li>
            <li>
              <Link
                to="/integrations/preact-web-components"
                className="text-green-600 hover:underline"
              >
                🧩 Preact Web Components
              </Link>
              <span className="text-xs text-gray-500 ml-2">FACE Bridge</span>
            </li>
            <li>
              <Link
                to="/integrations/lit-web-components"
                className="text-green-600 hover:underline"
              >
                🔥 Lit Web Components
              </Link>
              <span className="text-xs text-gray-500 ml-2">W3C Context</span>
            </li>
            <li>
              <Link
                to="/integrations/xstate-statechart"
                className="text-green-600 hover:underline"
              >
                🔀 XState &amp; Effect Adapter
              </Link>
              <span className="text-xs text-gray-500 ml-2">
                Standard Schema
              </span>
            </li>
            <li>
              <Link
                to="/integrations/webmcp-scope"
                className="text-green-600 hover:underline"
              >
                🌐 WebMCP Tool Scope
              </Link>
              <span className="text-xs text-gray-500 ml-2">Browser MCP</span>
            </li>
            <li>
              <Link
                to="/integrations/ai-sdk-tools"
                className="text-green-600 hover:underline"
              >
                🤖 AI SDK v7 Tool Scope
              </Link>
              <span className="text-xs text-gray-500 ml-2">
                Approval &amp; Sink
              </span>
            </li>
            <li>
              <Link
                to="/integrations/advanced/form-builder"
                className="text-green-600 hover:underline"
              >
                📋 Form Builder
              </Link>
              <span className="text-xs text-gray-500 ml-2">Dynamic Forms</span>
            </li>
            <li>
              <Link
                to="/patterns/refs/canvas"
                className="text-green-600 hover:underline"
              >
                🎨 Canvas Integration
              </Link>
              <span className="text-xs text-gray-500 ml-2">
                Graphics &amp; Animation
              </span>
            </li>
            <li>
              <Link
                to="/integrations/advanced/concurrent-actions"
                className="text-green-600 hover:underline"
              >
                ⚡ Concurrent Actions
              </Link>
              <span className="text-xs text-gray-500 ml-2">
                Parallel Processing
              </span>
            </li>
          </ul>
        </div>
      </div>

      <div className="integration-features bg-gradient-to-r from-green-100 to-blue-100 p-6 rounded-lg mt-8">
        <h3 className="text-lg font-semibold mb-4">🌟 통합의 장점</h3>
        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <h4 className="font-medium mb-2 flex items-center">
              <span className="w-2 h-2 bg-green-500 rounded-full mr-2"></span>
              완성된 솔루션
            </h4>
            <p className="text-sm text-gray-600">
              실제 프로덕션 환경에서 사용할 수 있는 완성도 높은 구현
            </p>
          </div>
          <div>
            <h4 className="font-medium mb-2 flex items-center">
              <span className="w-2 h-2 bg-blue-500 rounded-full mr-2"></span>
              모범 사례
            </h4>
            <p className="text-sm text-gray-600">
              Context-Action 프레임워크의 모범 사례와 권장 패턴
            </p>
          </div>
          <div>
            <h4 className="font-medium mb-2 flex items-center">
              <span className="w-2 h-2 bg-purple-500 rounded-full mr-2"></span>
              확장 가능성
            </h4>
            <p className="text-sm text-gray-600">
              기존 코드를 기반으로 새로운 기능을 쉽게 추가할 수 있는 구조
            </p>
          </div>
          <div>
            <h4 className="font-medium mb-2 flex items-center">
              <span className="w-2 h-2 bg-yellow-500 rounded-full mr-2"></span>
              학습 효과
            </h4>
            <p className="text-sm text-gray-600">
              실제 사용 사례를 통한 효과적인 학습과 이해도 향상
            </p>
          </div>
        </div>
      </div>

      <div className="use-cases bg-white border border-gray-200 p-6 rounded-lg mt-8">
        <h3 className="text-lg font-semibold mb-4">📚 활용 시나리오</h3>
        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <h4 className="font-medium text-green-600 mb-2">
              🏢 엔터프라이즈 애플리케이션
            </h4>
            <ul className="text-sm text-gray-600 space-y-1">
              <li>• CRM 시스템의 고객 관리</li>
              <li>• ERP 시스템의 업무 프로세스</li>
              <li>• 프로젝트 관리 도구</li>
            </ul>
          </div>
          <div>
            <h4 className="font-medium text-green-600 mb-2">🚀 스타트업 MVP</h4>
            <ul className="text-sm text-gray-600 space-y-1">
              <li>• 빠른 프로토타입 구현</li>
              <li>• 최소 기능 제품 개발</li>
              <li>• 사용자 피드백 반영</li>
            </ul>
          </div>
        </div>
      </div>

      <div className="mt-8 p-6 bg-gray-50 rounded-lg">
        <h3 className="text-lg font-semibold mb-3">💡 통합 가이드</h3>
        <ul className="list-disc list-inside space-y-2 text-gray-700">
          <li>비즈니스 요구사항을 분석하고 적합한 예제를 선택하세요</li>
          <li>예제 코드를 기반으로 필요한 기능을 확장하세요</li>
          <li>성능과 사용자 경험을 동시에 고려하여 구현하세요</li>
          <li>테스트 코드를 작성하여 안정성을 보장하세요</li>
        </ul>
      </div>
    </div>
  );
}
