// `cap add ios`로 생성된 Xcode 프로젝트를 App Store 배포용으로 패치합니다.
// 환경변수: BUNDLE_ID, APP_VERSION, BUILD_NUMBER, TEAM_ID, PROFILE_NAME (TEAM_ID+PROFILE_NAME이 있으면 수동 서명으로 전환)
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export function patchPbxproj(text, { bundleId, version, build, teamId, profileName }) {
  let t = text
    .replace(/PRODUCT_BUNDLE_IDENTIFIER = [^;]+;/g, `PRODUCT_BUNDLE_IDENTIFIER = ${bundleId};`)
    .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`)
    .replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${build};`);
  if (teamId && profileName) {
    t = t.replace(/(\t+)CODE_SIGN_STYLE = Automatic;/g, (_, tabs) =>
      [
        'CODE_SIGN_STYLE = Manual;',
        `DEVELOPMENT_TEAM = ${teamId};`,
        'CODE_SIGN_IDENTITY = "Apple Distribution";',
        `PROVISIONING_PROFILE_SPECIFIER = ${JSON.stringify(profileName)};`,
      ]
        .map((line) => tabs + line)
        .join('\n'),
    );
  }
  return t;
}

export function patchInfoPlist(text) {
  let t = text.replace('<string>armv7</string>', '<string>arm64</string>');
  if (!t.includes('ITSAppUsesNonExemptEncryption')) {
    // 수출 규정 질문(암호화 사용 여부)을 매 업로드마다 받지 않도록 명시
    t = t.replace('</dict>\n</plist>', '\t<key>ITSAppUsesNonExemptEncryption</key>\n\t<false/>\n</dict>\n</plist>');
  }
  return t;
}

export function patchStoryboard(text) {
  return text.replace(
    '<color key="backgroundColor" systemColor="systemBackgroundColor"/>',
    '<color key="backgroundColor" red="0.9568627451" green="0.9294117647" blue="0.8784313725" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>',
  );
}

async function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const app = join(root, 'mobile/ios/App');
  const opts = {
    bundleId: process.env.BUNDLE_ID || 'com.bravekoon.sketchcard',
    version: process.env.APP_VERSION || '1.0.0',
    build: process.env.BUILD_NUMBER || '1',
    teamId: process.env.TEAM_ID,
    profileName: process.env.PROFILE_NAME,
  };
  const edit = async (file, fn) => writeFile(file, fn(await readFile(file, 'utf8')));
  await edit(join(app, 'App.xcodeproj/project.pbxproj'), (t) => patchPbxproj(t, opts));
  await edit(join(app, 'App/Info.plist'), patchInfoPlist);
  await edit(join(app, 'App/Base.lproj/LaunchScreen.storyboard'), patchStoryboard);
  // 아이콘(1024, 알파 없음) · 스플래시
  await copyFile(join(root, 'mobile/assets/icon-1024.png'), join(app, 'App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png'));
  for (const f of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) {
    await copyFile(join(root, 'mobile/assets/splash-2732.png'), join(app, 'App/Assets.xcassets/Splash.imageset', f));
  }
  console.log('iOS 프로젝트 패치 완료:', opts.bundleId, opts.version, `(${opts.build})`, opts.teamId ? '수동 서명' : '자동 서명 유지');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
