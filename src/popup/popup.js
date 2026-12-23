(() => {
  'use strict';

  const ZETA_URL = 'https://zeta-ai.io/';

  const byId = (id) => document.getElementById(id);

  // 배경이 아예 답하지 못한 때도 실패한 답과 똑같이 다룬다.
  function ask(message) {
    return chrome.runtime.sendMessage(message)
      .catch((error) => ({ ok: false, error: error.message }));
  }

  async function refresh() {
    const { ok, error, letters, demo } = await ask({ type: 'list' });
    if (ok) render(letters, demo);
    else showError(error);
  }

  // 성공하면 저장소가 바뀌면서 다시 그려진다. 실패하면 스위치가 눌린 채 남으므로 저장된 값으로 되돌린다.
  async function change(message) {
    const { ok, error } = await ask(message);
    showError(ok ? '' : error);
    if (!ok) refresh();
  }

  function showError(message) {
    byId('error').textContent = message;
    byId('error').hidden = !message;
  }

  function render(letters, demo) {
    const now = Date.now();
    const inState = (state) => letters.filter((letter) => Letter.stateOf(letter, now, demo) === state);

    const arrived = inState('arrived').map((letter) => letterRow(letter, 'arrived', '편지 도착'));
    const waiting = inState('waiting').map((letter) =>
      letterRow(letter, 'waiting', `${Letter.arrivalText(letter, now)} 도착`));
    byId('letters').replaceChildren(...arrived, ...waiting);

    const readCount = inState('read').length;
    byId('read-count').textContent = `전한 편지 ${readCount}통은 각 대화방의 편지함에 있어요.`;
    byId('read-count').hidden = readCount === 0;
    byId('empty').hidden = letters.length > 0;
    byId('demo').checked = demo;
  }

  function letterRow(letter, state, stateText) {
    const row = byId('letter-row').content.firstElementChild.cloneNode(true);
    const name = letter.roomName || letter.to;
    row.classList.add(state);
    row.dataset.ll = state;
    row.querySelector('.name').textContent = name;
    row.querySelector('.state').textContent = stateText;
    row.querySelector('.room').addEventListener('click', () => openRoom(letter.roomUrl));

    const discard = row.querySelector('.discard');
    if (state === 'arrived') {
      const label = (text) => {
        discard.textContent = text;
        discard.ariaLabel = `${name} 편지 ${text}`;
      };
      label('버리기');
      discard.addEventListener('click', (event) => {
        // 버리면 다음 편지가 그 자리로 올라온다. 두 번 눌렀을 때 그 편지까지 버리지 않게 한다.
        if (event.detail > 1) return;
        if (discard.textContent === '버리기') label('정말 버리기');
        else change({ type: 'discard', id: letter.id });
      });
      discard.addEventListener('keydown', (event) => { if (event.repeat) event.preventDefault(); });
      discard.addEventListener('blur', () => label('버리기'));
    } else {
      discard.remove();
    }
    return row;
  }

  function openRoom(url) {
    if (url.startsWith(ZETA_URL)) chrome.tabs.create({ url });
  }

  byId('demo').addEventListener('change', (event) => {
    change({ type: 'demo', on: event.target.checked });
  });
  chrome.storage.onChanged.addListener(refresh);
  refresh();
})();
