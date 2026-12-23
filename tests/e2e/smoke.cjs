// e2e 스모크: node tests/e2e/smoke.cjs [baseUrl] [screenshotDir]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const base = process.argv[2] || 'http://localhost:5173/';
const shots = process.argv[3];
const shot = async (page, name) => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: `${shots}/${name}.png` }); } };

async function draw(page, selector, pts) {
  const box = await page.locator(selector).boundingBox();
  await page.mouse.move(box.x + box.width * pts[0][0], box.y + box.height * pts[0][1]);
  await page.mouse.down();
  for (const [x, y] of pts.slice(1)) await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 6 });
  await page.mouse.up();
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto(base);
  await page.getByText('첫 덱 만들기').waitFor();
  await shot(page, '01-empty');

  // 덱 만들기
  await page.getByRole('button', { name: /첫 덱 만들기/ }).click();
  await page.getByRole('textbox', { name: '새 덱 이름' }).fill('영어 단어');
  await page.keyboard.press('Enter');
  await page.getByText('아직 카드가 없어요').waitFor();
  await shot(page, '02-deck-empty');

  // 카드 만들기 (앞면 → 뒷면)
  await page.getByRole('button', { name: /카드 추가/ }).click();
  await page.locator('.pad-canvas').waitFor();
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await page.getByText('앞면에 먼저 글씨를 써 주세요').waitFor();
  await draw(page, '.pad-canvas', [[.2, .5], [.3, .3], [.4, .7], [.5, .3], [.6, .6], [.8, .4]]);
  await page.getByRole('button', { name: '형광펜' }).click();
  await draw(page, '.pad-canvas', [[.15, .8], [.85, .8]]);
  await page.getByRole('button', { name: '되돌리기' }).click();
  await page.getByRole('button', { name: '다시 실행' }).click();
  await shot(page, '03-editor-front');
  await page.getByRole('tab', { name: /뒷면/ }).click();
  await page.getByRole('button', { name: '펜', exact: true }).click();
  await page.getByLabel('색상 2').click();
  await draw(page, '.pad-canvas', [[.25, .4], [.5, .7], [.75, .3]]);
  await page.getByRole('button', { name: '저장하고 다음 카드' }).click();
  await page.getByText('저장했어요. 다음 카드를 써 보세요').waitFor();
  assert.equal(await page.getByRole('tab', { name: /앞면/ }).getAttribute('aria-selected'), 'true');
  // 두 번째 카드
  await draw(page, '.pad-canvas', [[.3, .3], [.7, .7]]);
  await page.getByRole('tab', { name: /뒷면/ }).click();
  await draw(page, '.pad-canvas', [[.3, .7], [.7, .3]]);
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await page.getByRole('heading', { name: '카드 2장', exact: true }).waitFor();
  await shot(page, '04-deck');

  // 공부
  await page.getByRole('button', { name: /공부 시작/ }).click();
  await page.locator('.flip').waitFor();
  await page.keyboard.press('Space');
  await page.locator('.grades').waitFor();
  await shot(page, '05-study-flipped');
  assert.match(await page.locator('.grade.g2 small').innerText(), /2일/);
  await page.keyboard.press('1'); // 다시 → 큐 뒤로
  await page.getByText(/1 \/ 2/).waitFor();
  await page.keyboard.press('Space'); await page.keyboard.press('3');
  await page.keyboard.press('Space'); await page.keyboard.press('4');
  await page.getByText('오늘 공부 끝!').waitFor();
  await shot(page, '06-summary');
  await page.getByRole('button', { name: '덱으로 돌아가기' }).click();
  await page.getByText('오늘 공부를 모두 마쳤어요').waitFor();

  // 새로고침 후에도 유지 + 홈 통계
  await page.reload();
  await page.getByText('오늘 공부를 모두 마쳤어요').waitFor();
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.locator('.deck-name', { hasText: '영어 단어' }).waitFor();
  assert.equal(await page.locator('.stat b').nth(1).innerText(), '1', '연속 공부 1일');
  await shot(page, '07-home');

  // 백업 저장 → 전체 삭제(덱 삭제) → 복원
  await page.getByRole('button', { name: '메뉴' }).click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('menuitem', { name: /전체 백업 저장/ }).click()]);
  const backupPath = await dl.path();
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  assert.equal(backup.decks.length, 1);
  assert.equal(backup.cards.length, 2);
  await page.locator('.deck').click();
  await page.getByRole('button', { name: '덱 메뉴' }).click();
  await page.getByRole('menuitem', { name: /덱 삭제/ }).click();
  await page.getByRole('button', { name: '삭제', exact: true }).click();
  await page.getByText('첫 덱 만들기').waitFor();
  await page.getByRole('button', { name: '메뉴' }).click(); // 빈 홈에도 메뉴가 있어야 한다
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: /백업 불러오기/ }).click(),
  ]);
  await chooser.setFiles(backupPath);
  await page.locator('.deck-name', { hasText: '영어 단어' }).waitFor();
  await page.getByText('덱 1개, 카드 2장을 불러왔어요').waitFor();

  // 잘못된 파일
  await page.getByRole('button', { name: '메뉴' }).click();
  const [bad] = await Promise.all([
    page.waitForEvent('filechooser'),
    page.getByRole('menuitem', { name: /백업 불러오기/ }).click(),
  ]);
  await bad.setFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
  await page.getByText('SketchCard 백업 파일이 아니에요.').waitFor();

  // 저장하지 않고 나가도 홈에서 이어서 쓰기 (앱이 꺼진 상황 = 새로고침)
  await page.locator('.deck').click();
  await page.getByRole('button', { name: /카드 추가/ }).click();
  await page.locator('.pad-canvas').waitFor();
  await draw(page, '.pad-canvas', [[.3, .3], [.6, .6]]);
  await page.getByRole('button', { name: '글자 입력' }).click();
  await page.getByRole('textbox', { name: '앞면 글자' }).fill('이어쓰기');
  await page.getByRole('button', { name: '넣기' }).click();
  await page.waitForTimeout(700); // 자동 보관(0.4초) 대기
  await page.goto('about:blank');
  await page.goto(base);
  await page.locator('.draft-tag').waitFor();
  await shot(page, '09-home-recent');
  await page.locator('.recent-item').first().click();
  await page.getByText('작성하던 내용을 이어서 불러왔어요').waitFor();
  await shot(page, '10-draft-restored');
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await page.getByRole('button', { name: '그대로 저장' }).click();
  await page.getByRole('heading', { name: '카드 3장', exact: true }).waitFor();
  await page.getByRole('button', { name: '뒤로' }).click();
  await page.locator('.recent-item').first().waitFor();
  assert.equal(await page.locator('.draft-tag').count(), 0, '저장하면 초안이 사라짐');

  // 한글 파일 → 새 덱, 가장 최근 덱이 맨 위
  for (const file of ['words.hwp', 'words.hwpx']) {
    await page.getByRole('button', { name: '메뉴' }).click();
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: /한글 파일로/ }).click()]);
    await fc.setFiles(`${__dirname}/../fixtures/${file}`);
    await page.locator('.import-item').nth(3).waitFor();
    await page.locator('.import-item input').first().uncheck();
    await shot(page, '11-import');
    await page.getByRole('button', { name: '카드 3장 만들기' }).click();
    await page.getByRole('heading', { name: '카드 3장', exact: true }).waitFor();
    await page.waitForTimeout(100);
    await shot(page, '12-imported-deck');
    await page.getByRole('button', { name: '뒤로' }).click();
    await page.locator('.deck').first().waitFor();
    assert.match(await page.locator('.deck-name').first().innerText(), /^words/);
  }
  await page.getByRole('button', { name: '메뉴' }).click();
  const [locked] = await Promise.all([page.waitForEvent('filechooser'), page.getByRole('menuitem', { name: /한글 파일로/ }).click()]);
  await locked.setFiles(`${__dirname}/../fixtures/locked.hwp`);
  await page.getByText(/암호가 걸린 한글 파일/).waitFor();

  // 데스크톱 폭 확인
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.locator('.deck').first().click();
  await shot(page, '08-desktop-deck');

  assert.deepEqual(errors, [], '콘솔 오류 없음');
  await browser.close();
  console.log('E2E OK');
})().catch((e) => { console.error(e); process.exit(1); });
