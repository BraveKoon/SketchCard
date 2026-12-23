# SketchCard

손으로 쓴 앞뒷면으로 만드는 **암기 카드 앱** (Sketch 시리즈). 색은 베이지 · 화이트 · 오렌지이고, 화면 구조(하단 탭: 홈 · 덱 · 검색 · 도구)는 SketchPDF와 같습니다.

- 📱 **iOS** — Capacitor 래퍼, **GitHub Actions**로 빌드해서 TestFlight 업로드 (EAS/Expo 미사용)
- 🖥️ **Windows `.exe` / macOS `.pkg`** — Electron + electron-builder, GitHub Actions로 빌드
- 🧩 **SketchTool 번들** — 같은 코드가 `mount(root, options)` 모듈로도 배포됩니다 (아래 참고)
- 로그인·서버·광고 없음. 데이터는 전부 기기 안(IndexedDB)에 저장됩니다.

## 무료로 푼 기능 (보통 유료인 것들)

| 기능 | 이 앱 |
|---|---|
| 덱 · 카드 개수 | 무제한 |
| 펜 / 형광펜 / 지우개 / 6색 / 3단계 굵기, 애플 펜슬 필압 · 손바닥 무시 | 무료 |
| 간격 반복(헷갈린 카드는 더 자주) + 버튼마다 다음 복습 시점 미리보기 | 무료 |
| 뒷면부터 보기 · 전체 섞어서 연습(일정에 영향 없음) | 무료 |
| 한글 파일(.hwp 5.x, .hwpx)의 표·단어장을 카드로 가져오기, 키보드 글자 카드 | 무료 |
| 최근 편집순 덱 · 이어서 작업하기 · 쓰던 카드 자동 보관 | 무료 |
| 덱 이름 · 카드 글자 · 도구 검색 | 무료 |
| 인쇄 / PDF 저장 (A4 8장, 양면 인쇄 대응) | 무료 |
| 백업 저장 · 불러오기, 덱 단위 내보내기(공유) | 무료 |
| 실행 취소(덱/카드 삭제 직후), 연속 공부 일수 | 무료 |

## 구조

```
app/        웹 앱 본체 (빌드 도구 없음, ES 모듈). 모든 플랫폼이 이 폴더를 그대로 씁니다.
  js/srs.js        복습 스케줄(SM-2 변형) — 순수 함수
  js/draw.js       손글씨 엔진(벡터 획 저장, 필압, 형광펜, 지우개, 되돌리기)
  js/store.js      IndexedDB
  js/backup.js     백업 파일 형식/검증/저장
  js/hangul.js     한글 문서(.hwp 5.x / .hwpx) 읽기 — 외부 라이브러리 없음 (js/inflate.js로 압축 해제)
  js/doc-cards.js  문서의 표·줄 → 카드 후보
  js/recent.js     최근 편집순 · 이어서 작업하기
  js/app.js        화면 · 라우터 · `mount()`
  sketchcard.module.json   SketchTool용 모듈 매니페스트
desktop/    Electron 래퍼 (Windows exe · macOS pkg)
mobile/     Capacitor 설정 (iOS 프로젝트는 CI에서 `cap add ios`로 생성)
scripts/    sync-web.mjs(app → 각 래퍼 복사), ios-configure.mjs(Xcode 프로젝트 패치), serve.mjs
tests/      단위 테스트(node:test) + Playwright E2E
.github/workflows/  ci.yml · ios-testflight.yml · desktop-release.yml
```

## 로컬 실행

```bash
npm ci
npm run serve            # http://localhost:5173
npm test                 # 단위 테스트
npx playwright install chromium && npm run e2e   # (serve 실행 중에) E2E
cd desktop && npm ci && npm start                # Electron으로 실행
```

## iOS → TestFlight (GitHub Actions)

워크플로: `.github/workflows/ios-testflight.yml` — Actions 탭에서 **Run workflow** 하거나 `v*` 태그를 푸시.
macOS 러너에서 `cap add ios` → 프로젝트 패치 → `xcodebuild archive` → IPA 내보내기 → `altool`로 업로드합니다.
빌드 번호는 `github.run_number`(자동 증가), 버전은 태그(`v1.2.3`) 또는 루트 `package.json`입니다.

### 1회 준비

1. App Store Connect에서 번들 ID `com.bravekoon.sketchcard`로 **앱을 먼저 생성** (다른 ID를 쓰려면 저장소 *Variables*에 `IOS_BUNDLE_ID`).
2. Apple Developer에서 **Apple Distribution 인증서**(.p12 내보내기)와 **App Store 프로비저닝 프로파일**(위 번들 ID용) 생성.
3. App Store Connect → 사용자 및 액세스 → 통합 → **API 키** 생성(권한: App Manager 이상).
4. 저장소 *Settings → Secrets and variables → Actions*에 아래 시크릿 등록:

| 시크릿 | 값 |
|---|---|
| `IOS_DIST_CERT_P12_BASE64` | `base64 -i cert.p12` 결과 |
| `IOS_DIST_CERT_PASSWORD` | .p12 내보낼 때 정한 비밀번호 |
| `IOS_PROVISION_PROFILE_BASE64` | `base64 -i profile.mobileprovision` 결과 |
| `APPLE_TEAM_ID` | 10자리 팀 ID |
| `ASC_KEY_ID` / `ASC_ISSUER_ID` | API 키의 Key ID / Issuer ID |
| `ASC_KEY_P8` | `AuthKey_XXXX.p8` 파일 내용 전체 |

> SketchPDF 워크플로와 시크릿 이름이 다르면, 이 파일의 `secrets.*` 이름만 바꾸면 됩니다.
> 러너/Xcode는 Variables `IOS_RUNNER`(기본 `macos-26`)로 교체할 수 있습니다.

## Windows `.exe` / macOS `.pkg`

워크플로: `.github/workflows/desktop-release.yml` — 수동 실행하면 Artifacts에서 받고, `v*` 태그를 푸시하면 **GitHub Release**에 자동 첨부됩니다.

- Windows: `SketchCard-<버전>-win-x64.exe` (NSIS 설치 프로그램)
- macOS: `SketchCard-<버전>-mac-universal.pkg` (Intel + Apple Silicon)
- 코드 서명 인증서가 없는 **미서명 빌드**입니다. Windows는 SmartScreen에서 "추가 정보 → 실행", macOS는 pkg를 우클릭 → 열기(또는 시스템 설정 → 개인정보 보호 및 보안 → "확인 없이 열기")가 필요합니다. 서명하려면 `CSC_LINK` / `CSC_KEY_PASSWORD` 등 electron-builder 시크릿을 추가하고 `electron-builder.config.cjs`의 `identity: null`을 제거하세요.

## SketchTool로 묶기

릴리스마다 `SketchCard-sketchtool-module-<버전>.zip`이 함께 만들어집니다(= `app/` 폴더 + 매니페스트).
SketchTool 셸은 `sketchcard.module.json`을 읽고 다음처럼 마운트하면 됩니다.

```js
import { mount } from './sketchcard/js/app.js';
await mount(containerEl, { dbName: 'sketchcard', routePrefix: '/sketchcard', storagePrefix: 'sketchcard.' });
```

`routePrefix`로 해시 라우트(`#/sketchcard/deck/…`)를, `dbName`/`storagePrefix`로 저장소를 분리하므로 다른 Sketch 앱과 충돌하지 않습니다.

## 알려 둘 점

- 한글 파일은 **가져오기만** 됩니다(카드를 한글 파일로 내보내기는 없음). 글자와 표만 읽고 그림·수식·자동 번호는 가져오지 않습니다. 암호·배포용 문서와 한글 97 이전 파일은 열 수 없습니다.
- 데이터는 기기 로컬에만 있습니다. 기기를 바꿀 때는 *메뉴 → 전체 백업 저장*을 쓰세요. (클라우드 동기화는 아직 없음)
- iOS 앱 내 인쇄(`window.print`)는 WKWebView에서 제한될 수 있어, 모바일에서는 덱 내보내기(공유 시트)를 우선 사용하세요.
