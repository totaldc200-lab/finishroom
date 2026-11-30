# 인수인계 (HANDOFF)

규칙은 루트의 `AGENTS.md`를 따릅니다. 기록은 최신 항목이 맨 위에 오게 추가합니다.

## 현재 상태 요약
- 기준 브랜치: `main` (PR #1 머지 완료, dc067d3; 2026-11-30)
- 소유자 승인: ChatGPT/Codex의 직접 푸시 및 PR 머지 허용. 전체 테스트 통과 및 force-push 금지는 유지.
- 테스트: `node tests/security-check.cjs` → 27/27 통과 (2026-12-01)
- 의존성: mediabunny·@mediabunny/prores 1.66.5, @suemor/libav-hevc 0.1.1
- 남은 항목: F-03 폰트 self-host, F-05 HEVC 디코더 Worker 분리, F-07 클릭재킹, F-10 Safari 확인(사람), F-11 libav 내장 FFmpeg가 오래됨

## 진행 중 (잠금)
| 항목 | 에이전트 | 시작 | 메모 |
|---|---|---|---|
| (없음) | | | |

## 질문 / 막힌 것
- F-10: 실제 Safari에서의 동작 확인은 사람이 해야 합니다.

## 기록
| 날짜 | 에이전트 | 브랜치@커밋 | 한 일 | 테스트 | 다음 할 일 |
|---|---|---|---|---|---|
| 2026-12-01 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | main(dc067d3) 병합 후 F-04 수정: 테스트훅 `__FR_TEST` 게이트, 로컬모드 localhost 한정, 테스트 2건 추가(수정 전 코드에서 실패 확인) | 27/27 | F-03 폰트 self-host, F-11 조사 |
| 2026-11-30 | ChatGPT/Codex | main@dc067d3 | 사용자 승인으로 PR #1 머지, AGENTS에 직접 푸시·머지 권한 반영 | 기존 Claude 기록 25/25 확인; 직접 재실행 안 함, GitHub commit status 없음, Safari 미검증 | F-10 Safari 확인 및 F-04/F-03 후속 작업 |
| 2026-11-30 | Claude | ccr-7f9d7924-5dyc1m@eb0e313 | 자동 보안 테스트 추가, mediabunny 1.66.5 업그레이드(F-12), 협업 규칙(AGENTS.md) 작성 | 25/25 | F-04 테스트훅 숨기기 또는 F-03 폰트 |
