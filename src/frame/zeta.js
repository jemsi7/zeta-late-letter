// 제타 화면의 구조를 아는 코드는 이 파일에만 둔다. 제타가 바뀌면 여기만 고친다.

(() => {
  const PICK = {
    input: 'textarea[name="message"]',
    dock: '[data-testid="chat-bottom-dock"]',
    title: '[data-testid="chat-header-profile"]',
    row: '[role="log"] [data-key]',
    shownReply: '.swiper-slide-active', // 다시 쓰기로 답장이 여러 개면 지금 보이는 것
    text: '.chat',
    mine: '.self-end', // 내 말풍선은 오른쪽,
    theirs: '.self-start', // 상대 말풍선은 왼쪽에 붙는다. 지문은 둘 다 아니다.
    speaker: 'span.caption1',
    writing: '[data-streaming-reply]',
  };

  const SIZE = 44; // 우체통 단추의 크기

  function input() {
    return document.querySelector(PICK.input);
  }

  function roomName() {
    return textOf(document.querySelector(PICK.title));
  }

  // 머리글에는 플롯 이름이 나온다. 캐릭터 이름은 마지막으로 말한 말풍선에서 읽는다.
  function partner() {
    const bubbles = rows().flatMap((row) => texts(row).filter((el) => el.closest(PICK.theirs)));
    return bubbles.length ? speakerOf(bubbles.at(-1)) : '';
  }

  // 대화가 멈춘 곳, 곧 마지막 메시지의 마지막 문장
  function scene() {
    const last = rows().map(rowText).filter(Boolean).at(-1) || '';
    const sentences = last.split(/(?<=[.!?…”"])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
    return [...(sentences.at(-1) || '')].slice(0, Letter.LIMIT.scene).join('');
  }

  // 리액트가 만든 입력창은 값을 그냥 넣으면 알아채지 못한다.
  // 원래 설정자로 넣고 input 이벤트를 보내면 사람이 친 것과 같아진다.
  function fill(text) {
    const box = input();
    if (!box) return false;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(box, text);
    box.dispatchEvent(new Event('input', { bubbles: true }));
    box.focus();
    return box.value === text;
  }

  // 편지가 든 줄을 아래에서부터 찾는다. 바로 다음 줄에 상대의 글이 나오기 시작해야 보낸 것으로 친다.
  // 전송이 실패하면 다음 줄이 없으니 편지는 도착한 채로 남는다.
  // after는 입력창에 넣을 때 마지막이던 줄이다. 그 위에 있는 같은 글은 지난번에 보낸 것이다.
  function trace(letter, after) {
    if (Letter.contains(input()?.value ?? '', letter)) return { sent: false, reply: null };

    const all = rows();
    const list = all.slice(all.findIndex((row) => row.dataset.key === after) + 1);
    const at = list.findLastIndex((row) => Letter.contains(rowText(row), letter));
    const next = at < 0 ? null : list[at + 1];
    if (!next || isMine(next) || !rowText(next)) return { sent: false, reply: null };
    return { sent: true, reply: next.querySelector(PICK.writing) ? null : rowText(next) };
  }

  // 대화가 바뀌거나 입력창이 자라면 알린다. 답장이 써지는 동안에도 0.3초마다 한 번씩만 부른다.
  function watch(callback) {
    let timer = null;
    const soon = () => {
      timer ??= setTimeout(() => {
        timer = null;
        callback();
      }, 300);
    };
    const onInput = (event) => event.target === input() && soon();

    const observer = new MutationObserver(soon);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    document.addEventListener('input', onInput);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener('input', onInput);
    };
  }

  // 우체통을 놓을 자리. 입력창 위에 뜨는 제타의 '맨 아래로' 단추를 비켜 그보다 위에 둔다.
  // 대화가 짧으면 그 자리에 마지막 줄의 고치기, 다시 쓰기 단추가 온다. 그때는 그 위로 올린다.
  function anchor() {
    const dock = document.querySelector(PICK.dock);
    const right = 8;
    const bottom = dock ? innerHeight - dock.getBoundingClientRect().top + 56 : 120;
    const floor = innerHeight - bottom;
    const covered = [...(rows().at(-1)?.querySelectorAll('button') ?? [])]
      .map((button) => button.getBoundingClientRect())
      .find((box) => box.right > innerWidth - right - SIZE && box.bottom > floor - SIZE && box.top < floor);
    return { right, bottom: covered ? innerHeight - covered.top + 8 : bottom };
  }

  function rows() {
    return [...document.querySelectorAll(PICK.row)];
  }

  function texts(row) {
    return [...(row.querySelector(PICK.shownReply) || row).querySelectorAll(PICK.text)];
  }

  function rowText(row) {
    return texts(row).map(textOf).filter(Boolean).join('\n');
  }

  function isMine(row) {
    return texts(row).some((el) => el.closest(PICK.mine));
  }

  function speakerOf(el) {
    for (let box = el.parentElement; box; box = box.parentElement) {
      const name = box.querySelector(PICK.speaker);
      if (name) return textOf(name);
    }
    return '';
  }

  function textOf(el) {
    return el ? el.innerText.trim() : '';
  }

  function lastKey() {
    return rows().at(-1)?.dataset.key;
  }

  globalThis.Zeta = { input, roomName, partner, scene, fill, lastKey, trace, watch, anchor };
})();
