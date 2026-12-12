// APP_VERSION 환경변수로 버전을 덮어쓸 수 있습니다(태그 빌드용).
const pkg = require('./package.json');

module.exports = {
  appId: 'com.bravekoon.sketchcard',
  productName: 'SketchCard',
  copyright: 'SketchCard',
  extraMetadata: { version: process.env.APP_VERSION || pkg.version },
  directories: { output: 'dist', buildResources: 'build' },
  files: ['main.js', 'package.json', 'www/**/*'],
  artifactName: 'SketchCard-${version}-${os}-${arch}.${ext}',
  win: {
    icon: 'build/icon.png',
    target: [{ target: 'nsis', arch: ['x64'] }],
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    perMachine: false,
    createDesktopShortcut: true,
    shortcutName: 'SketchCard',
  },
  mac: {
    icon: 'build/icon.png',
    category: 'public.app-category.education',
    identity: null, // 서명 인증서가 없으면 서명 없이 빌드 (Gatekeeper 안내는 README 참고)
    target: [{ target: 'pkg', arch: ['universal'] }],
  },
  pkg: {
    installLocation: '/Applications',
    allowAnywhere: true,
    allowCurrentUserHome: true,
    isRelocatable: false,
  },
};
