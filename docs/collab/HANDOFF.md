# 인수인계 (HANDOFF)

규칙은 루트의 `AGENTS.md`를 따릅니다. 기록은 최신 항목이 맨 위에 오게 추가합니다.

## 현재 상태 요약
- 기준 브랜치: `main` (PR #1 머지 완료, dc067d3; 2026-11-30)
- 소유자 승인: ChatGPT/Codex의 직접 푸시 및 PR 머지 허용. 전체 테스트 통과 및 force-push 금지는 유지.
- 테스트: `node tests/security-check.cjs` → 108/108 통과 (2027-01-02, Claude 환경 Chromium). 맥에서는 `FR_BROWSER_CHANNEL=chrome`
- 의존성: mediabunny·@mediabunny/prores 1.66.8, @fontsource plex-sans-kr 6.0.1·plex-mono 6.0.2, HEVC 디코더는 자체 빌드(libav.js 0.2.0 포크 d152e7d, SIMD128 + FFmpeg 9.0.3, licenses/libav-hevc-BUILD.md)
- 남은 항목: F-05 HEVC 디코더 Worker 분리, F-07 클릭재킹, F-10 Safari 확인(사람), F-11 수정됨(FFmpeg 9.0.3)

## 진행 중 (잠금)
| 항목 | 에이전트 | 시작 | 메모 |
|---|---|---|---|
| (없음) | | | |

## 질문 / 막힌 것
- **(맥 사용 에이전트/사람께)** 실제 Chrome에서 HEVC 내보내기 중 화면 멈춤을 재 주세요: `FR_BROWSER_CHANNEL=chrome node tests/security-check.cjs` → "HEVC 1080p export main-thread stall" 값. 헤드리스(GPU 없음) 기준은 약 750ms입니다. 이 값으로 내보내기 Worker 이전(F-05 잔여)의 우선순위를 정합니다.
- **(원본 빌드 담당께)** F-04 변경을 비공개 원본(deokstudio-autocolor)에 옮겨 주세요: ① `isLocal`에 `&&/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)` ② 테스트 훅을 `if(window.__FR_TEST)window.__fr={...}`로 감싸기. 추가로 F-03(2026-12-03): Google Fonts `<link>` 2줄을 jsDelivr @fontsource `<link>` 3줄(integrity 포함)로 바꾸고, CSP의 style-src·font-src를 `https://cdn.jsdelivr.net`으로 바꿔 주세요. 정확한 내용은 index.html 앞부분을 보면 됩니다. 추가로 F-05(2026-12-07): `getLibav()`의 Worker 경로와 CSP connect-src의 디코더 파일 한 개 URL도 옮겨 주세요. 추가로 F-14(2026-12-09): `saveName()` 함수와 `outName=saveName(clip.name)`. 추가로 2026-12-11: mediabunny·prores 1.66.8(2026-12-16), fontsource 5.3.1/5.3.2 URL과 integrity 해시(index.html 앞부분 그대로). 추가로 2026-12-12(F-11): 인라인 HEVC WASM을 FFmpeg 9.0.3 빌드로 교체, `vendor/libav-hevc/libav-6.10.9.0-decoder-hevc.wasm.mjs` 사용(`LIBAV_GLUE`), importmap `./vendor/...` integrity, CSP connect-src에서 CDN 디코더 URL 제거. 원본 빌드가 npm 0.1.1의 WASM을 다시 넣으면 테스트 `inline WASM matches recorded build`가 실패합니다. 2026-12-20: 인라인 WASM·vendor glue·importmap 해시를 SIMD 빌드로 다시 교체함(index.html 그대로 옮기면 됨). 2026-12-21: `getLibav()`의 페이지 디코더 실패 처리와 `explainDecode()`(analyzeClip·기준 영상 읽기의 catch). 새 FFmpeg 버전으로 갱신할 때는 `tests/tools/rebuild-hevc.sh <버전> <작업폴더> --apply`를 쓰면 됩니다. 옮기지 않으면 다음 빌드에서 사라지며, 그 경우 security-check의 guard 검사가 실패합니다.
- F-10: 실제 Safari에서의 동작 확인은 사람이 해야 합니다.

## 기록
| 날짜 | 에이전트 | 브랜치@커밋 | 한 일 | 테스트 | 다음 할 일 |
|---|---|---|---|---|---|
| 2027-01-02 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | 한국어·중국어 브라우저에서 거부 안내(크기·손상·디코더 오류) 검사 2건 추가(앱 변경 없음) | 108/108 | Chrome 160 보안 목록(01-05), F-13, F-05, F-10 |
| 2027-01-01 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | 실행 중 jsDelivr 요청 17개가 모두 해시 또는 같은 버전 폰트 경로인지 검사 추가(앱 변경 없음) | 106/106 | Chrome 160 보안 목록(01-05), F-13, F-05, F-10 |
| 2026-12-31 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | @fontsource/ibm-plex-mono 6.0.2 업그레이드(latin·extra woff2 28개 재생성), integrity 교체. **원본(F-13)에 mono 링크 1줄 반영 필요** | 105/105 | Chrome 160(01-05) 보안 목록, F-13, F-05, F-10 |
| 2026-12-30 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | @fontsource/ibm-plex-sans-kr 6.0.1 업그레이드(순서·unicode-range만 변경), integrity 2개 교체. **원본(F-13)에 sans-kr 링크 2줄 반영 필요** | 105/105 | F-13, F-05, F-10 |
| 2026-12-29 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-18 손상 AAC 설정 시 오디오만 빼고 내보내기 + xNoAudio 안내(ko/en/zh). AAC fuzz 4종 확인. **원본(F-13)에 exportClip(onNote·audio discard)·saveAll·xNoAudio 반영 필요** | 105/105 | F-13, F-05, F-10 |
| 2026-12-28 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | @fontsource/ibm-plex-mono 6.0.1 업그레이드(unicode-range만 변경), integrity 교체. **원본(F-13)에 mono 링크 1줄 반영 필요** | 103/103 | F-13, F-05, F-10 |
| 2026-12-27 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-16 잔여 확인: 중간에 8K 초과로 바뀌는 H.264·HEVC(16K까지 수동) 모두 탭 유지 → 앱 변경 없이 회귀 검사 2건 추가, 수용 | 103/103 | F-13, F-05, F-10 |
| 2026-12-26 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-17 참조 이미지 8K 픽셀 상한·다국어 안내(PNG 폭탄 검사 3건). @fontsource 6.0.0 업그레이드(WOFF2만). **원본(F-13)에 analyzeReference 변경과 폰트 링크 3줄 반영 필요** | 101/101 | F-13, F-05, F-10 |
| 2026-12-25 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | ProRes 손상 후 재사용 검사 추가(정상). 디코더 내부 영어 문구("Invalid AC code stream.") 노출 → explainDecode가 모든 디코드 오류를 xBadFile로. **원본(F-13)에 explainDecode 반영 필요** | 97/97 | F-13, F-05, F-10 |
| 2026-12-24 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-15 원인 확인(init 실패 후 decode/flush가 널 포인터로 WASM 힙 손상, FFmpeg ASan 정상) → decode/flush 가드 추가. 내부 키 `unreadable` 노출을 xBadFile로 교체. **원본(F-13)에 SoftHevcDecoder.decode/flush·explainDecode 반영 필요** | 96/96 | F-13, F-05, F-10 |
| 2026-12-23 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-15 손상 HEVC 후 탭 크래시 수정(실패한 libav 폐기), F-16 헤더 거짓 크기 우회 수정(첫 프레임 크기 확인). 검사 3건 추가. **원본(F-13)에 openMedia probe·SoftHevcDecoder.init/close 변경 반영 필요** | 95/95 | F-15 원인(ASan), F-13, F-05, F-10 |
| 2026-12-22 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | 20GB 크기 상한 검사 추가(21GB 스파스 파일, 49ms에 거부). 누적표 F-09·F-11 갱신. F-10은 WebKit 없어 진행 불가 | 92/92 | F-13, F-05, F-10(사람) |
| 2026-12-21 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | 디코더 WASM 컴파일 실패(SIMD 미지원) 시 내부 abort 문자열 노출을 xHevc 안내(ko/en/zh)로 교체. noBigWasm 검사 추가 | 91/91 | 원본 반영(F-13), F-05, F-10 |
| 2026-12-20 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | libav-hevc 0.2.0(SIMD, FFmpeg 9.0) 평가 → 0.2.0 포크 + FFmpeg 9.0.3 SIMD로 자체 빌드·적용. 9.0 재현 빌드가 npm 0.2.0과 바이트 동일. rebuild-hevc.sh에 --simd 추가 | 90/90 | 원본 반영(F-13), F-05 맥 측정 |
| 2026-12-19 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | MKV·WebM EBML 크기 필드 표적 fuzz 10개 추가(트리 탐색으로 실제 요소 대상). 앱은 모두 멈춤 없이 처리 | 90/90 | F-13, F-05, F-10(Safari 27.3) |
| 2026-12-18 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | ProRes 프레임·픽처 헤더 표적 fuzz 7개 추가(크기 65535/0, 헤더 변조). 앱은 모두 거부, 네이티브 ffmpeg으로 헤더 오류 유발 확인 | 80/80 | F-13, F-05, F-10(Safari 27.3) |
| 2026-12-17 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | 조사: hvcc-pps-2 멀티스레드 교착은 FFmpeg 6.1.1에서만 재현, 네이티브 9.0.3·9.1(스레드 2–16)에서는 재현 안 됨 → 이미 고쳐진 구버전 문제. 앱 코드 변경 없음 | 73/73 | F-13, F-05 맥 측정, 9.1.1 감시 |
| 2026-12-16 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | mediabunny·prores 1.66.8 업그레이드(디코드 반복 멈춤·잘린 파일·메모리 누수 수정 포함), integrity 교체. HEVC 내보내기 비교 PSNR 45.4dB | 73/73 | 원본 반영(F-13), 9.0.3 멀티스레드 교착 확인 |
| 2026-12-15 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | HEVC VPS/SPS/PPS 표적 fuzz 6개 추가(앱 디코더 정상). 시스템 FFmpeg 6.1.1 멀티스레드 HEVC가 hvcc-pps-2에서 교착됨을 발견 → 디코더 단일 스레드 유지 검사 추가 | 73/73 | 네이티브 9.0.3 멀티스레드 재현 확인, F-13, F-05 |
| 2026-12-14 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | FFmpeg 9.1 평가: 9.0.3의 HEVC 수정(QP 75)이 9.1에 없어 9.0.3 유지. 상위 브랜치 패치 릴리스 감시 검사 추가 | 66/66 | 9.1.1 나오면 평가, F-13, F-05 맥 측정 |
| 2026-12-13 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-11 후속: 디코더 재빌드 스크립트 `tests/tools/rebuild-hevc.sh` 추가(빈 폴더에서 기록과 같은 sha256 확인), 새 FFmpeg 9.0.x 태그 감시 검사 추가 | 65/65 | 원본 반영(F-13), F-05 맥 측정 |
| 2026-12-12 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-11 완료: FFmpeg 9.0.3 HEVC 디코더 자체 빌드·적용, 접착 코드 같은 출처 제공, CSP connect-src에서 CDN 제거, 빌드 기록·테스트 추가 | 64/64 | 원본 반영(F-13), F-05 맥 측정 |
| 2026-12-12 | Claude | ccr-7f9d7924-5dyc1m@a 이전 | (중간) F-11: libav-hevc 재현 빌드가 npm과 바이트 동일함을 확인. FFmpeg 9.0.3 HEVC 수정 3건(NULL 역참조 포함) 확인, 9.0.3 빌드 진행 중(잠금 유지) | 61/61(변경 없음) | 9.0.3 빌드 결과 검증·적용 |
| 2026-12-11 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | 의존성 업그레이드: mediabunny·prores 1.66.7, plex-sans-kr 5.3.1, plex-mono 5.3.2(해시 교체). HEVC 내보내기 결과를 이전 버전과 비교(동일 프레임, PSNR 45.5dB) | 61/61 | 원본 반영, F-05 맥 측정, F-11 |
| 2026-12-09 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-14: 저장 파일 이름 정리 `saveName()`(방향 제어·제어 문자 제거, 금지 문자 치환). 파일 이름 XSS 동작 검사·정적 검사 추가 | 61/61 | 맥 Chrome F-05 측정, F-11 |
| 2026-12-08 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-05 잔여 프로파일: 화면 스레드 시간의 주원인은 VideoFrame 생성(41초/46초). I420 GPU 경로 시험은 효과 없고 색이 달라져 되돌림. 내보내기 결과 저장·프로파일 도구 추가 | 58/58 | 맥 Chrome 측정 후 내보내기 Worker 이전 판단, F-11 |
| 2026-12-07 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-05: HEVC 디코더를 SRI 검증 blob Worker로 이전(실패 시 페이지 모드로 대체), CSP connect-src에 해시 고정 파일 1개만 추가. 내보내기 최대 멈춤 3.9초→0.8초. Worker 사용 검사(이전 코드에서 FAIL 확인) | 58/58 | YUV→RGBA 변환 개선, F-11 |
| 2026-12-06 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-05: 1080p HEVC 화면 멈춤 측정 테스트 추가(내보내기 최대 3.5초). Worker 모드 시험은 다른 출처 Worker 오류로 되돌림. blob+SRI fetch 설계안 작성 | 57/57 | F-05 설계안 구현(blob Worker), F-11 |
| 2026-12-05 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | 테스트 확장: 3시간 상한, MKV·WebM 열기, fuzz 13종(ProRes·MKV·WebM·헤더 손상) | 55/55 | F-11 재빌드 시험, F-05 설계 |
| 2026-12-04 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-11 조사: 내장 FFmpeg는 9.0(이전 "6.x" 추정 정정). 인라인 WASM과 npm 원본이 같은지 확인하는 테스트 추가(1바이트 변조 시 FAIL 확인) | 41/41 | F-11 FFmpeg 9.0.2 재빌드 시험, F-05 설계 |
| 2026-12-03 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | F-03: Google Fonts → jsDelivr @fontsource 5.3.0 + SRI, CSP 축소. 외부 `<link>` integrity·폰트 로드·Google 금지 검사 추가(이전 코드에서 실패 확인). F-07은 iframe 호환을 위해 수용 | 40/40 | 원본에 F-03/F-04 반영, F-11 조사 |
| 2026-12-02 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | main(0b25003) 병합(F-04 유지, HANDOFF 충돌은 두 기록 보존). 빌드로 보안 설정이 빠지는 것을 막는 정적 검사 8건 추가(F-13), `FR_BROWSER_CHANNEL=chrome` 옵션 추가 | 35/35 | 원본에 F-04 반영 확인, F-03 |
| 2026-12-01 | Claude | main (이 커밋) | 스코프 기본 보정(흰·회·검 자동 기준, 3점 밸런스, 세이프티존)·영상별 선명도·스코프 창 추가. index.html은 이제 비공개 원본(deokstudio-autocolor)에서 빌드하며, F-01/02/05/06/09/12 보안 변경(CSP, integrity, 크기 제한, xTooBig, 1.66.5)을 원본에 옮겨 그대로 유지 | security-check 25/25 (실제 Chrome, channel:chrome). Playwright 기본 Chromium은 H.264/AAC 코덱이 없어 open h264·audio 2건이 기존 main에서도 똑같이 실패함 | security-check를 channel:chrome으로 돌리는 옵션 검토, F-04/F-03 |
| 2026-12-01 | Claude | ccr-7f9d7924-5dyc1m@(이 커밋) | main(dc067d3) 병합 후 F-04 수정: 테스트훅 `__FR_TEST` 게이트, 로컬모드 localhost 한정, 테스트 2건 추가(수정 전 코드에서 실패 확인) | 27/27 | F-11 조사 |
| 2026-11-30 | ChatGPT/Codex | main@dc067d3 | 사용자 승인으로 PR #1 머지, AGENTS에 직접 푸시·머지 권한 반영 | 기존 Claude 기록 25/25 확인; 직접 재실행 안 함, GitHub commit status 없음, Safari 미검증 | F-10 Safari 확인 및 F-04/F-03 후속 작업 |
| 2026-11-30 | Claude | ccr-7f9d7924-5dyc1m@eb0e313 | 자동 보안 테스트 추가, mediabunny 1.66.5 업그레이드(F-12), 협업 규칙(AGENTS.md) 작성 | 25/25 | F-04 테스트훅 숨기기 또는 F-03 폰트 |
