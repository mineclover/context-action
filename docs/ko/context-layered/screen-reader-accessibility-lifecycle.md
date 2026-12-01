# 스크린리더 관점 기능 설계 및 작성 방법론

**Status:** Optional Profile / Design Approach  
**Spec / Decision IDs:** `CA-IIC-*`, `CA-SPEC-EVIDENCE-001`  
**관련 가이드:**
- [상호작용 의도 계약(IIC)](/ko/context-layered/interaction-intent-contract)
- [상호작용 의도 계약에서 구현까지의 흐름](/ko/context-layered/interaction-intent-implementation-flow)
- [스펙 기반 코드 작성 가이드](/ko/context-layered/spec-to-code-authoring-guide)
- [스펙·이슈·문서 관리](/ko/context-layered/change-management-convention)
- [폴더 구조](/ko/context-layered/architecture/folder-structure)

> [!NOTE]
> **선택적 설계 관점 (기본 중심 표준 아님):** 이 문서는 기존 Context-Action 아키텍처나 시각 중심 워크플로를 대체하는 의무 표준이 아니라, 필요할 때 선택해 적용할 수 있는 **설계 렌즈이자 옵션 프로파일 접근법**입니다. 복잡한 상호작용을 1차원 구조로 단순화하거나, 키보드·보조공학·A2UI/에이전트 표면의 의미 계약을 명확히 정의하고 싶을 때 선택적으로 활용합니다.

스크린리더는 시각적 배치를 걷어내고 화면을 **1차원 선형 접근성 트리(Accessibility Tree)**—랜드마크, 헤딩 계층, 시맨틱 Role, 접근 가능한 이름(Accessible Name), 실시간 상태·값, 키보드 경로, 포커스 이동, 단일 라이브 리전 안내—로만 해석합니다. 이 1차원 선형 관점을 기능을 정의하고 설계하는 렌즈로 사용하면, 시각적 레이아웃에 들어가기 전에 **모호한 버튼 의도·고아 포커스·과잉 피드백·권한 차단 설명 누락**을 조기에 드러낼 수 있습니다.

---

## 1. 선형 접근성 관점의 5단계 기능 정의 · 설계 방법론

이 접근법으로 기능을 정의하고 설계할 때는 화면 배치보다 아래 5단계를 먼저 고정합니다.

| 단계 | 핵심 설계 질문 | 도출 산출물 | Context-Action / 계약 연결 |
| --- | --- | --- | --- |
| **Step 1 · 1차원 내러티브 기반 과업 분해** | 2차원 공간 배치(옆·아래·색상) 없이 위에서 아래로 읽었을 때도 작업 흐름이 자연스러운가? | 랜드마크 지도(`navigation`, `main`, `complementary`, `dialog`), 헤딩 계층(`h1 -> h2 -> h3`), 단계별 읽기 순서(`readingOrder`) | 시각 카드에 가려진 논리 그룹과 불필요한 장식 탐색을 제거 |
| **Step 2 · 최소 컨트롤 & 상태 어휘 확정** | 기능을 수행하는 데 필요한 최소한의 네이티브 컨트롤과 상태 집합은 무엇인가? | 컨트롤 매핑표(`button` = 도메인 명령, disclosure/tab = 뷰 제어, `input[type="checkbox"]` = 이진 상태, `output` = 계산 값) + 명시적 상태(`idle` \| `pending` \| `success` \| `error` \| `blocked`) | `BusinessActionIntent`와 `LayoutActionIntent` 분리(`No Mixed Payloads`)를 설계 단계에서 강제 |
| **Step 3 · 액션 이후 포커스 연속성 계약** | 생성·삭제·인라인 제출·패널 닫기·권한 거부 직후 키보드 포커스는 어디로 가야 하는가? | `포커스 전이표` (`Trigger -> Outcome -> Next Focus Target -> Fallback`) | 리렌더 없이 DOM 포커스를 복귀시키기 위해 `RefContext` 핸들로 소유 |
| **Step 4 · 피드백 예산 & 단일 안내 소유자 지정** | 상태 변화 중 "말로 안내해야 할 사건"과 "네이티브 상태로 충분한 사건"은 무엇인가? | 피드백 예산(`none` / `polite` / `assertive`) 및 단일 `aria-live` 소유자 1곳 지정 | 정산 후 `useActionObserver`에서 1회만 발행(토스트·상태·배너 중복 안내 금지) |
| **Step 5 · 실패·차단·복구 경로 우선 설계** | 실행 불가·권한 차단·검증 실패 시 사용자는 무엇을 듣고 어떻게 복구하는가? | `Negative contract`, 오류 설명 ID(`aria-describedby`), `blocked` 사유·해제 조건, 취소/되돌리기 경로 | `useActionGuard` fail-closed 차단 및 도메인 오류 코드 반환과 직결 |

---

## 2. 적용 예시: 인라인 체크리스트 (토글 · 빠른 추가 · 삭제 · 권한 차단)

운영 레코드를 다루는 체크리스트 표면(`ChecklistView`)을 위 5단계로 정의한 예시는 다음과 같습니다.

1. **1차원 내러티브**: `<main>` 랜드마크 → `<h2>` 목록 제목 + 완료 요약 `<output>`(`"완료 N / M"`) → 항목 `<ul>` 목록 → 빠른 추가 `<form>`(`<label>` + 텍스트 `<input>` + 추가 `<button>`)
2. **컨트롤 & 상태 어휘**:
   - 완료 토글 → 네이티브 `<input type="checkbox">` (`native-checked` 노출) + `BusinessActionIntent`(`data.patchRow`)
   - 빠른 추가 · 삭제 → 네이티브 `<button>` + `data.createRowInline` / `data.deleteRow`
   - 필터 접기/펼치기 → `LayoutActionIntent`(비즈니스 상태와 혼합 금지)
   - 권한 차단 행(`rights_gate !== 'passed'` 또는 `status === 'blocked'`) → 읽기 전용 표시 + `aria-describedby`로 차단 사유 연결
3. **포커스 연속성 표 (`RefContext`)**:
   - **체크 토글(`data.patchRow`)**: 토글한 체크박스에 포커스 유지(`retain-on-toggle`)
   - **빠른 추가(`data.createRowInline`)**: 연속 입력이 가능하도록 입력창 비운 뒤 입력창 포커스 유지
   - **항목 삭제(`data.deleteRow`)**: 다음 항목의 컨트롤로 이동 → 마지막 항목이었으면 이전 항목 → 목록이 비면 빠른 추가 입력창으로 이동(`document.body` 유실 방지)
   - **차단/검증 거부(`Guard`)**: 유발 컨트롤에 포커스 유지 후 `aria-describedby` 오류/차단 문구 참조
4. **피드백 예산 (단일 `aria-live` 소유자)**:
   - 체크 상태 전환 자체 → `none`(네이티브 체크박스 상태 변화로 자동 발화) + 필요 시 완료 개수 요약만 `polite` (`"완료 3 / 5"`)
   - 추가/삭제 완료 → `polite` 간결한 결과 요약 (`"항목 1건 추가됨. 총 6건"`)
   - 권한 차단/실패 → `assertive` 또는 인라인 오류 1곳에서만 안내(중복 발화 금지)

---

## 3. 2단계 검증 프로파일 (`pilot-default` vs `accessibility-first`)

프로젝트 성격과 목적에 따라 검증 게이트 강도를 선택할 수 있도록 프로파일을 분리합니다.

| 프로파일 | 자동·정적 게이트 | 키보드 경로 | 실 스크린리더 세션 검증 | 미실행 항목 처리 규칙 |
| --- | --- | --- | --- | --- |
| **`pilot-default`** (기본) | **필수** (`input[type="checkbox"]`, 네이티브 컨트롤, 접근 가능한 이름, WCAG 대비 페어링) | **필수** (탐색·조작·예측 가능한 포커스) | **선택** (`required: false`, 비차단) | 미실행 항목을 `passed`로 바꾸지 않고 `not_tested`로 유지 |
| **`accessibility-first`** (선택 프로파일) | **필수** (동일한 정적·대비 불변성) | **필수** (전체 키보드 동선 및 포커스 복귀) | **필수** (읽기 순서, 단일 라이브 리전 발화량, VoiceOver/NVDA 검증) | `not_tested`가 남아 있으면 `passed` 불가 (`partial` 또는 `blocked`) |

---

## 4. Context-Action 6계층에 매핑되는 6단계 라이프사이클 (`L0`–`L5`)

```mermaid
flowchart TD
    L0["L0: AX Intent & Profile (Spec / CA-IIC)"]
    L1["L1: Semantic Contract (contexts/ & RefContext)"]
    L2["L2: Pure Reading Model & Error Rules (business/)"]
    L3["L3: Focus & Announcement Orchestration (handlers/ or runtime/)"]
    L4["L4: Semantic Surface & ViewModel (actions/ + hooks/ + views/)"]
    L5["L5: Profile-Gated Proof & Lifecycle Sync (EVA + Section-YAML)"]

    L0 --> L1
    L1 --> L2
    L2 --> L3
    L3 --> L4
    L4 --> L5
    L5 -. "Regression or unverified trace" .-> L0
```

| 단계 | Context-Action 위치 | 소유하는 선형 접근성 계약 | 포커스 · 안내 불변 조건 |
| --- | --- | --- | --- |
| **`L0` · AX 인텐트 & 프로파일** | 기능 명세 / `CA-IIC-*` / Section-YAML(`a11y-surface-spec`) | 위 5단계 설계 수행 및 `pilot-default` / `accessibility-first` 선택 | 시각적 affordance를 축소할 때는 대체 접근성 신호를 함께 명시 |
| **`L1` · 시맨틱 계약** | `contexts/` (`*Contexts.tsx`) | `BusinessActionIntent`와 `LayoutActionIntent` 분리(`No Mixed Payloads`), 안내 채널(`polite` \| `assertive`) 및 `RefContext` 포커스 핸들(`focusTargetRef`) 선언 | 포커스 핸들은 `RefContext`에 두어 포커스 이동으로 리렌더가 발생하지 않도록 격리 |
| **`L2` · 순수 읽기 모델 & 오류 규칙** | `business/` | 순수 함수가 도메인 상태 코드, 필드 오류 ID(`aria-describedby` 대상), `idle` \| `pending` \| `success` \| `error` \| `blocked` 상태를 계산 | `business/` 내부에 DOM 호출이나 UI 안내 문구 직접 생성 금지 |
| **`L3` · 포커스 & 안내 오케스트레이션** | `handlers/` (`*HandlerRegistry.tsx`) 또는 `runtime/` | `useActionGuard`는 무효/권한 차단 액션을 fail-closed로 중단, `useActionCommandHandler`는 Store 커밋, `useActionObserver`는 단일 안내 발행 및 포커스 복귀 조율 | Step 3 포커스 전이표에 따라 `RefContext`로 결정론적 포커스 이동 |
| **`L4` · 시맨틱 표면 & 뷰모델** | `actions/`, `hooks/`, `views/` | `actions/`는 의도 전달, `hooks/`는 도메인 코드를 간결한 접근성 레이블/안내 문구로 번역, `views/`는 네이티브 HTML(`button`, `input[type="checkbox"]`, `label`, `fieldset`, `output`) 우선 렌더링 | Step 4 피드백 예산에 따라 **`aria-live` 소유자 1곳만 유지** |
| **`L5` · 프로파일 게이트 검증 & 이력 진화** | 테스트, `EVA` 리포트, `change-management-convention` | 자동 시맨틱/대비 검증 + 선택된 프로파일 필수 게이트 실행 후 상태 전이 (`draft -> reviewed -> accepted -> implemented -> audited -> superseded / deprecated`) | 수동/보조공학 미검사 항목은 `not_tested`로 보존(추정 통과 금지) |

---

## 5. 핵심 작성 규칙

1. **ARIA보다 네이티브 시맨틱 우선**: `<div role="...">`나 `<button role="checkbox">` 대신 `<input type="checkbox">`, `<button>`, `<label>`, `<fieldset>`, `<legend>`, `<output>`을 먼저 사용합니다.
2. **단일 라이브 리전 소유 원칙**: 액션 정산 결과는 지정된 하나의 라이브 리전으로만 안내하며 키 입력마다 과도한 발화를 만들지 않습니다.
3. **결정론적 포커스 복귀**: 항목 삭제, 인라인 추가, 패널 닫힘, 권한 거부 후 포커스 복귀 대상을 `RefContext`로 명시합니다.
4. **프로파일 기반 정직한 증거 기록**: `pilot-default`에서는 미실행 스크린리더 검사를 `{ status: 'not_tested', required: false }`로 남겨 내부 파일럿을 막지 않고, `accessibility-first`에서는 실 스크린리더 검증 완료 전까지 최종 승인을 보류(`partial`)합니다.

---

## 6. 뷰 계층 콘텐츠 · 접근성 i18n 패턴

이미 `business/`(도메인 코드)와 `views/`(UI 투영)가 분리되어 있으므로, 일반 UX 문구(`label`, `description`)와 접근성 텍스트(`a11yLabel`, `aria-live` 발화)를 하나의 슬롯 기반 View 사전(`view-content-catalog/v1`)으로 묶어 관리할 수 있습니다.

1. **`business/` · `handlers/`는 도메인 코드만 발행**: 로케일 문구 대신 `{ code, params }`만 상태에 기록합니다.
2. **`hooks/`에서 로케일 기반 AX 뷰모델 투영**: 현재 `locale` 사전에서 `contentKey`를 찾아 `{param}`을 치환하고, **WCAG 2.5.3 Label in Name** 규칙(`accessibleName = entry.a11yLabel ?? entry.label`)과 단일 발화 텍스트를 계산합니다.
3. **`views/`는 네이티브 HTML + 단일 `<output aria-live>` 바인딩만 소유**: `<label>`, `<input type="checkbox">`, `aria-describedby`, `<output aria-live>`만 렌더링하고 문구 조합 로직을 두지 않습니다.

<!-- @context-action-compile -->
```tsx
import { ActionRegister, type ActionPayloadMap } from '@context-action/core';
import { createStore, useStoreValue } from '@context-action/react';
import { useCallback } from 'react';

type Locale = 'ko' | 'en';
type AnnouncementPoliteness = 'none' | 'polite' | 'assertive';

interface DomainNotice {
  readonly code: 'action.toggleChecklist' | 'guard.rightsBlocked';
  readonly params: Readonly<Record<string, string | number>>;
}

interface ContentSlotEntry {
  readonly label: string;
  readonly description: string;
  readonly a11yLabel: string | null;
  readonly politeness: AnnouncementPoliteness;
  readonly template: string;
}

const VIEW_CONTENT_CATALOG: Readonly<
  Record<Locale, Readonly<Record<DomainNotice['code'], ContentSlotEntry>>>
> = {
  ko: {
    'action.toggleChecklist': {
      label: '{title}',
      description: '체크리스트 완료 상태를 전환합니다',
      a11yLabel: null,
      politeness: 'polite',
      template: '총 {total}개 중 {done}개 완료',
    },
    'guard.rightsBlocked': {
      label: '권한 차단됨',
      description: '권한 검토 전까지 읽기 전용입니다',
      a11yLabel: null,
      politeness: 'assertive',
      template: '{target} 항목은 읽기 전용입니다',
    },
  },
  en: {
    'action.toggleChecklist': {
      label: '{title}',
      description: 'Toggle checklist completion state',
      a11yLabel: null,
      politeness: 'polite',
      template: '{done} of {total} completed',
    },
    'guard.rightsBlocked': {
      label: 'Rights blocked',
      description: 'Read-only until rights review passes',
      a11yLabel: null,
      politeness: 'assertive',
      template: '{target} is read-only',
    },
  },
};

function formatTemplate(template: string, params: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (raw, key: string) =>
    key in params ? String(params[key]) : raw,
  );
}

interface ChecklistActions extends ActionPayloadMap {
  toggleItem: { id: string; done: boolean; rightsPassed: boolean };
}

export function createA11yChecklistRuntime() {
  const checkedStore = createStore<boolean>('checked', false);
  const noticeStore = createStore<DomainNotice | null>('notice', null);
  const register = new ActionRegister<ChecklistActions>({ name: 'A11yChecklist' });

  register.registerGuard('toggleItem', ({ id, rightsPassed }, controller) => {
    if (!rightsPassed) {
      noticeStore.setValue({ code: 'guard.rightsBlocked', params: { target: id } });
      controller.abort('RIGHTS_BLOCKED');
    }
  });

  register.registerCommand('toggleItem', ({ id, done }) => {
    checkedStore.setValue(done);
    noticeStore.setValue({
      code: 'action.toggleChecklist',
      params: { title: id, done: done ? 1 : 0, total: 1 },
    });
  });

  return { checkedStore, noticeStore, register };
}

export function useChecklistA11yViewModel(
  runtime: ReturnType<typeof createA11yChecklistRuntime>,
  locale: Locale,
  itemTitle: string,
) {
  const checked = useStoreValue(runtime.checkedStore);
  const notice = useStoreValue(runtime.noticeStore);
  const toggleEntry = VIEW_CONTENT_CATALOG[locale]['action.toggleChecklist'];
  const label = formatTemplate(toggleEntry.label, { title: itemTitle });
  const accessibleName = toggleEntry.a11yLabel ?? label;

  const activeEntry = notice ? VIEW_CONTENT_CATALOG[locale][notice.code] : null;
  const announcement =
    notice && activeEntry ? formatTemplate(activeEntry.template, notice.params) : '';
  const politeness: AnnouncementPoliteness = activeEntry?.politeness ?? 'none';

  const onToggle = useCallback(
    (nextDone: boolean) =>
      runtime.register.dispatch('toggleItem', {
        id: itemTitle,
        done: nextDone,
        rightsPassed: true,
      }),
    [runtime, itemTitle],
  );

  return {
    checked,
    label,
    accessibleName,
    description: toggleEntry.description,
    announcement,
    politeness,
    onToggle,
  };
}

export function A11yChecklistRow({
  runtime,
  locale,
  itemTitle,
}: {
  readonly runtime: ReturnType<typeof createA11yChecklistRuntime>;
  readonly locale: Locale;
  readonly itemTitle: string;
}) {
  const vm = useChecklistA11yViewModel(runtime, locale, itemTitle);
  return (
    <div>
      <label aria-label={vm.accessibleName}>
        <input
          type="checkbox"
          checked={vm.checked}
          aria-describedby="ax-row-desc"
          onChange={(event) => void vm.onToggle(event.currentTarget.checked)}
        />
        <span>{vm.label}</span>
      </label>
      <p id="ax-row-desc">{vm.description}</p>
      <output aria-live={vm.politeness === 'none' ? 'off' : vm.politeness}>
        {vm.announcement}
      </output>
    </div>
  );
}
```

### 6.1 대규모 확장 · 동기화 · 3단계 도입 관리 (`view-content-i18n-contract`)

번역 키와 로케일이 커져도 `business/`와 `handlers/`는 그대로 `{ code, params }`만 발행하며, 규모 변화는 **`hooks/` 로더와 외부 사전 저장 구조**에서만 흡수합니다. 전체 계약·스키마(`view-content-i18n-lock.v1`, `view-content-glossary.v1`, `view-content-delta-pack.v1`)는 `evidence-design-platform/specifications/view-content-i18n-contract.md`에 정의합니다.

- **계층별 무중단 매핑**:
  - `business/` · `runtime/`: 도메인 코드(`code`, `params`)만 유지해 1~3단계 모두 코드 수정 없음
  - `hooks/`: Stage 1 단일 사전 조회에서 Stage 2·3 도메인 샤드(`locales/messages/<locale>/<domain>.json`) 지연 로딩과 `requested locale -> baseLocale -> key` 결정론적 폴백으로 확장
  - `views/`: DOM 요소에 `data-content-key`와 라이브 리전 `data-announcement-key`를 유지해 4계층(`code` / `a2ui-surface` / `html-preview` / `spec-yaml`) 사용 위치 추적을 지원

| 도입 단계 | 규모 트리거 | 저장·동기화 모델 | 게이트·뷰어 운영 |
| :--- | :--- | :--- | :--- |
| **Stage 1 (파일럿)** | ~300 keys / 2개 로케일 | 로케일별 단일 `view-content-catalog/v1` + 100% 키 대칭 검증 | 단일 `content-viewer.html` + 프리뷰 언어 토글 |
| **Stage 2 (팀·도메인 확장)** | 300~3,000 keys / 복수 도메인 | **Contract vs Message 분리** + 도메인 샤딩 + `sourceHash` 락 + `glossary.json` | PR(`critical`·접근성·플레이스홀더 차단) vs Release(전체 동기화) 2단 게이트 |
| **Stage 3 (대규모 자동화)** | 3,000+ keys / 다국어·TMS | **Delta Pack** 증분 추출(`unused` 제외) + ICU MessageFormat 서브셋 + TMS/LLM 배치 | 증분 사용 위치 추적 + 샤드 지연 로딩 Work Queue + Dead-Key GC |


