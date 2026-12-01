# Screen-Reader-Lens Feature Design & Authoring Approach

**Status:** Optional Profile / Design Approach  
**Spec / Decision IDs:** `CA-IIC-*`, `CA-SPEC-EVIDENCE-001`  
**Related Guides:**
- [Interaction Intent Contract (IIC)](/en/context-layered/interaction-intent-contract)
- [Interaction Intent to Implementation Flow](/en/context-layered/interaction-intent-implementation-flow)
- [Spec-to-Code Authoring Guide](/en/context-layered/spec-to-code-authoring-guide)
- [Specification, Issue, and Documentation Management](/en/context-layered/change-management-convention)
- [Folder Structure](/en/context-layered/architecture/folder-structure)

> [!NOTE]
> **Optional Design Lens (Not a Mandatory Central Standard):** This guide documents an **optional profile and feature-design approach**, not a mandatory central axis replacing standard Context-Action or visual-first workflows. Adopt it selectively when a surface benefits from linearizing complex UX, hardening keyboard/assistive-technology flows, or clarifying semantic affordances for agent-driven / A2UI interfaces.

A screen reader strips away visual layout and exposes an interface solely as a **linear Accessibility Tree**: landmarks, heading outline, semantic roles, accessible names, live states, keyboard navigation paths, focus movement, and concise announcements. Treating that 1D linearized projection as a feature-design lens reveals missing names, ambiguous intents, orphaned focus, and noisy feedback before any CSS or visual component is built.

---

## 1. Five-Step Feature Definition & Design Methodology (Linear AX-Lens)

When applying this approach to define and design a new feature, work through five steps from 1D structure to recovery before writing layout styles:

| Step | Core Design Question | Concrete Artifact Produced | Context-Action / Intent Tie-In |
| --- | --- | --- | --- |
| **Step 1 · Task Decomposition as a 1D Linear Narrative** | How is the feature read and navigated top-to-bottom without 2D proximity cues? | Landmark map (`navigation`, `main`, `complementary`, `dialog`), strict heading outline (`h1 -> h2 -> h3`), and step reading order | Reveals hidden grouping that visual cards alone would obscure. |
| **Step 2 · Minimal Control & State Vocabulary** | What is the smallest set of native semantic controls and explicit states? | Control table (`button` = domain command, disclosure/tab = view layout, `input[type="checkbox"]` = binary state, `output` = derived value) + state union (`idle` \| `pending` \| `success` \| `error` \| `blocked`) | Enforces `BusinessActionIntent` vs `LayoutActionIntent` separation (`No Mixed Payloads`). |
| **Step 3 · Post-Action Focus Continuity Contract** | Where does keyboard focus go after every create, delete, inline commit, modal close, or abort? | `Focus Transition Table` (`Trigger -> Outcome -> Next Focus Target -> Fallback`) | Owned by `RefContext` focus handles so focus moves without store re-renders. |
| **Step 4 · Feedback Budget & Single-Announcement Contract** | What must actually be spoken aloud vs exposed passively by native state? | Feedback budget tagging each outcome as `none` (silent/native), `polite` (settled summary), or `assertive` (blocking error) + single `aria-live` owner | Executed once per settled action in `useActionObserver` (never duplicated across toast + status + banner). |
| **Step 5 · Failure, Blocked & Recovery Paths First** | How does a user understand why an action is blocked, invalid, or failed and recover cleanly? | `Negative contract`, inline error ID (`aria-describedby`), `blocked` reason + review condition, and reset/undo path | Enforced via `useActionGuard` fail-closed checks and typed domain error codes. |

---

## 2. Worked Example: Inline Checklist Row (Toggle, Quick-Add, Delete, Rights-Blocked)

Consider a checklist surface operating on operational records (`ChecklistView`):

1. **1D Narrative**: `<main>` Landmark → `<h2>`Checklist Title + completion `<output>` ("Done N / M") → `<ul>` list of items → Quick-Add `<form>` (`label` + text `input` + submit `button`).
2. **Control & State Vocabulary**:
   - Item toggle → `<input type="checkbox">` (exposes `native-checked`) dispatching `BusinessActionIntent` (`data.patchRow`).
   - Quick-add submit & delete → native `<button>` dispatching `data.createRowInline` / `data.deleteRow`.
   - Section collapse/filter drawer → `LayoutActionIntent` (kept out of business state).
   - Blocked items (`rights_gate !== 'passed'` or `status === 'blocked'`) → checkbox disabled or read-only with visible reason via `aria-describedby`.
3. **Focus Continuity Table (`RefContext`)**:
   - **Toggle (`data.patchRow`)**: stay on the toggled checkbox (`retain-on-toggle`).
   - **Quick-Add (`data.createRowInline`)**: clear input and keep focus on input for rapid batch entry (or move to newly added item if navigating).
   - **Delete (`data.deleteRow`)**: move focus to next item's delete/checkbox control, or previous item, or Quick-Add input when list becomes empty (never drop focus to `document.body`).
   - **Blocked / Validation Abort (`Guard`)**: move or retain focus on triggering control and point `aria-describedby` to the rejection explanation.
4. **Feedback Budget (Single `aria-live` Owner)**:
   - Toggle checked state → `none` (screen reader reads native checked transition automatically) + `polite` summary update only if needed (`"Done 3 of 5"`).
   - Inline add / delete → `polite` concise count/result (`"Added item. 6 total."`).
   - Guard/rights block → `assertive` or focused inline message (`"Read-only: rights gate pending."`), **one owner only**.

---

## 3. Two-Tier Verification Profile (`pilot-default` vs `accessibility-first`)

Select the profile matching your project's goal so pilot velocity and assistive-technology rigor stay independent:

| Profile | Automated & Static Gates | Keyboard Path | Live Screen-Reader Audit | Rule on Unexecuted Checks |
| --- | --- | --- | --- | --- |
| **`pilot-default`** (Default) | **Required** (`input[type="checkbox"]`, native buttons/controls, accessible names, WCAG contrast pairing) | **Required** (reachable, operable, predictable focus) | **Optional** (`required: false`, non-blocking) | Never mark `passed`; record `not_tested` explicitly. |
| **`accessibility-first`** (Opt-in) | **Required** (same static & contrast invariants) | **Required** (full keyboard-only flow & focus return) | **Required** (reading order, single live-region verbosity, VoiceOver/NVDA check) | Cannot advance to `passed` while `not_tested`; stays `partial` or `blocked`. |

---

## 4. Six-Stage Authoring Lifecycle (`L0`–`L5`) Mapped to Context-Action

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

| Stage | Context-Action Home | Linear Accessibility Contract Owned | Focus & Announcement Invariants |
| --- | --- | --- | --- |
| **`L0` · AX Intent & Profile** | Feature Spec / `CA-IIC-*` / Section-YAML (`a11y-surface-spec`) | Complete Steps 1–5 above and pick `pilot-default` or `accessibility-first` | Do not remove a visual affordance without naming its replacement accessible signal. |
| **`L1` · Semantic Contract** | `contexts/` (`*Contexts.tsx`) | Separate `BusinessActionIntent` and `LayoutActionIntent` (`No Mixed Payloads`); declare typed announcement channel (`polite` \| `assertive`) and `RefContext` focus handles | Focus handles live in `RefContext` so focus return never triggers store re-renders. |
| **`L2` · Pure Reading-Model & Error Rules** | `business/` | Pure functions emit domain status codes, deterministic field error IDs (`aria-describedby` targets), and explicit `idle` \| `pending` \| `success` \| `error` \| `blocked` states | Zero DOM calls, zero localized prose inside `business/`. |
| **`L3` · Focus & Announcement Orchestration** | `handlers/` (`*HandlerRegistry.tsx`) or `runtime/` | `useActionGuard` fails closed on invalid/rights-blocked operations; `useActionCommandHandler` commits stores; `useActionObserver` emits one announcement & triggers focus restoration | Focus moves deterministically via `RefContext` per the Step 3 transition table. |
| **`L4` · Semantic Surface & ViewModel** | `actions/`, `hooks/`, `views/` | `actions/` sends semantic intents; `hooks/` maps domain codes into concise announcements & accessible labels; `views/` renders native HTML first (`button`, `input[type="checkbox"]`, `label`, `fieldset`, `output`) | Strict single `aria-live` owner per state change (Step 4 budget). |
| **`L5` · Profile-Gated Proof & Lifecycle Evolution** | Tests, `EVA` report, `change-management-convention` | Run automated semantic/contrast checks + profile-required screen-reader checks; advance lifecycle status (`draft -> reviewed -> accepted -> implemented -> audited -> superseded / deprecated`) | Missing manual checks remain `not_tested` (not promoted to `passed`). |

---

## 5. Non-Negotiable Authoring Rules

1. **Native Semantics Before ARIA**: Prefer native `<input type="checkbox">`, `<button>`, `<label>`, `<fieldset>`, `<legend>`, `<output>`, and table/heading elements over custom `<div role="...">` or `<button role="checkbox">`.
2. **Single Live-Region Owner**: Announce settled outcomes through one live region (`polite` for completion/progress, `assertive` only for urgent blocking errors); avoid keystroke-level chatter.
3. **Explicit Focus Recovery**: Every remove, inline submit, panel close, or guard rejection must define where keyboard focus lands next via `RefContext`.
4. **Honest Profile Evidence**: Under `pilot-default`, unexecuted screen-reader checks stay `{ status: 'not_tested', required: false }`; under `accessibility-first`, sign-off stays `partial` until live screen-reader verification completes.

---

## 6. View-Layer Content & Accessibility i18n Pattern

Because `business/` and `views/` are already separated, visible UX copy and accessibility strings (`accessibleName`, `description`, `aria-live` announcements) can share one slot-based View catalog (`view-content-catalog/v1`):

1. **`business/` emits domain codes only**: handlers/runtime store `{ code, params }` instead of locale-specific text.
2. **`hooks/` projects the localized AX ViewModel**: looks up `contentKey` in the active `locale` dictionary, interpolates `{param}` templates cleanly, enforces **WCAG 2.5.3 Label in Name** (`accessibleName = entry.a11yLabel ?? entry.label`), and exposes one settled announcement.
3. **`views/` renders native HTML + single live region**: binds `<label>`, `<input type="checkbox">`, `aria-describedby`, and one `<output aria-live="polite">` (or `assertive`) without owning copy logic.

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

### 6.1 Large-Scale Content Governance, Sync & Staged Adoption

As content keys and locales scale, `business/` and `handlers/` continue emitting `{ code, params }` unchanged; scaling is absorbed inside **`hooks/` projection loaders and external catalog shards**. Full lock, glossary, and delta-pack schemas are codified in `evidence-design-platform/specifications/view-content-i18n-contract.md`.

- **Invariant Layer Mapping Across Stages**:
  - `business/` & `runtime/`: emit domain `{ code, params }` only — zero domain code rewrites across Stage 1–3
  - `hooks/`: evolves from a single-file catalog at Stage 1 to lazy-loaded domain shard catalogs (`locales/messages/<locale>/<domain>.json`) with deterministic fallback (`requested locale -> baseLocale -> key`) at Stage 2–3
  - `views/`: binds `data-content-key` and `data-announcement-key` on rendered elements to feed 4-layer (`code` / `a2ui-surface` / `html-preview` / `spec-yaml`) usage tracking

| Stage | Quantitative Trigger | Storage & Sync Model | Gate & Viewer Operations |
| :--- | :--- | :--- | :--- |
| **Stage 1 (Pilot)** | ~300 keys / 2 locales | Single catalog per locale (`view-content-catalog/v1`) + strict key symmetry | Single `content-viewer.html` + live preview language switcher |
| **Stage 2 (Multi-Feature)** | 300–3,000 keys / multiple domains | **Contract vs Message split** + domain sharding + `sourceHash` lock + `glossary.json` | 2-tier CI gate: PR (`critical`, WCAG 2.5.3, placeholder) vs Release (all locales synced) |
| **Stage 3 (Large-Scale Auto)** | 3,000+ keys / multi-locale + TMS | Incremental **Delta Pack** (`unused` skipped) + ICU MessageFormat subset + TMS/LLM batching | Incremental usage scan + sharded Work Queue viewer + Dead-Key GC |


