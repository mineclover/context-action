# CA-CAPABILITY-001: Platform Capability 계약 및 호스트 런타임 비공개 인큐베이션

**상태:** accepted (private incubation)  
**소유자:** Framework Architecture & Platform Integration  
**관련 이슈/스펙:** CA-CAPABILITY-001 (Platform Capability 통합 설계안)

## 맥락

Context-Action은 애플리케이션 실행 의도와 반응형 상태를 UI 프레임워크로부터 분리합니다. 이를 브라우저, 네이티브 호스트, 서버, AI 에이전트 등 다양한 실행 환경의 기능 소비로 확장하려면 **Application Action**과 **Platform Capability**를 분리하는 명시적 계약, 클라이언트와 호스트 간 직렬화된 와이어 경계, WebView 재로드 이후에도 유지되는 호스트 소유 세션, 그리고 기존 코어·스토어·툴 프로토콜 패키지의 책임을 바꾸지 않는 `ActionRegister` 생명주기 연동이 필요합니다.

## 검토한 선택지

- **`@context-action/core` 하위 subpath 추가**: 런타임 스키마 검증, 와이어 메시지 봉투, 호스트 게이트웨이, 세션 매니저는 zero-dependency 액션 파이프라인 코어에 속하지 않으므로 기각했습니다.
- **`@context-action/tool-protocol`에 통합**: `tool-protocol`은 `ActionRegister`나 `StateStore`에 의존하지 않고 LLM/MCP 도구 스키마 경계만 소유하도록 설계되었으므로 기각했습니다.
- **비공개 인큐베이션 패키지(`@context-action/capability`) 신설**: 외부 실험 저장소에서 계약, 실행 경계, 호스트 어댑터를 검증한 뒤 공개 승격 여부를 판단할 수 있으므로 채택했습니다.

## 결정

`@context-action/core`와 `@context-action/store-core`에만 의존하는 비공개 인큐베이션 패키지 `@context-action/capability`(`packages/capability`, `private: true`, `0.0.0`)를 `private-host-support` 계층에 도입합니다.

- 런타임 소스는 철저히 프레임워크 중립(`lib: ["ES2022"]`, DOM·React 런타임 의존성 0개)을 유지합니다.
- `CapabilityClient`와 `CapabilityGateway` 사이에는 비동기 직렬화 와이어 경계(`handshake`, `discover`, `request`, `response`, `cancel`, `event`, `subscribe`, `unsubscribe`, `snapshot`)를 강제합니다.
- 연결 식별자, 오리진 검증, 계약 버전, 입출력 런타임 스키마, OS 권한 판정, 지속 세션(`CapabilitySessionManager`) 생명주기의 최종 권한은 Host Gateway가 소유합니다.
- `bindCapabilityAction`으로 `ActionRegister`(`Guard` -> `Result` -> `Observer`)를 연동해 Capability 실행이 확정된 뒤에만 도메인 스토어가 커밋되도록 합니다.

## 결과와 invariant

- 기존 패키지(`@context-action/core`, `@context-action/store-core`, `@context-action/tool-protocol`, `@context-action/react`)의 책임은 변경되지 않습니다.
- Capability Provider는 애플리케이션 비즈니스 스토어를 직접 수정하지 않으며, 결과 반영 여부는 Action이 결정합니다.
- 호스트 소유 세션(`survivesClientReload: true`)은 클라이언트/WebView 생명주기와 독립적으로 유지되며 `snapshot`과 `createCapabilityStateProjection`으로 복원됩니다.
- 공개 패키지 승격은 외부 호스트 검증(Web Workbench + RN WebView Host)과 별도 표면 승격 리뷰를 거친 후에만 진행합니다.

## 검증 증거

- 패키지: [`packages/capability`](../../../../packages/capability/README.md)
- 단위 테스트: `packages/capability/test/*.test.ts`
- 집중 게이트: `pnpm --filter @context-action/capability build && pnpm --filter @context-action/capability type-check && pnpm --filter @context-action/capability test`

## 되돌림 또는 migration 조건

외부 호스트 실험에서 별도 Capability 계층이 불필요하다고 판명되면 폐기하거나 기존 패키지로 통합하며, 공개 패키지로 승격할 때는 공개 API·호스트 어댑터·릴리즈 코호트 거버넌스를 확정한 뒤 진행합니다.
