import { mount } from './app.js';

mount(document.getElementById('app')).catch((e) => {
  console.error(e);
  document.getElementById('app').textContent = '저장소를 열 수 없어요. 브라우저의 사생활 보호 모드를 끄고 다시 시도해 주세요.';
});
