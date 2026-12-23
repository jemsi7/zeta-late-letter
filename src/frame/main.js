// 제타 화면(Zeta), 우체통(Mailbox), 보관소(background)를 잇는다.

(async () => {
  const css = await (await fetch(chrome.runtime.getURL('src/frame/mailbox.css'))).text();
  let mailbox = null;
  let roomId = null;
  let letters = [];
  let demo = false;
  const filledAfter = new Map(); // 편지를 입력창에 넣을 때 대화의 마지막 줄

  // 대화창은 zeta-ai.io 안에 든 다른 주소의 프레임이라 어느 방인지 스스로는 모른다.
  // 탭 주소를 볼 수 있는 background에 물어본다.
  async function refresh() {
    if (!connected()) return stop();
    const { room } = await ask({ type: 'room' });
    if (!room || !Zeta.input()) return hide();
    if (room.roomId !== roomId) hide(); // 쓰던 편지가 다른 방으로 부쳐지면 안 된다.
    roomId = room.roomId;

    const answer = await ask({ type: 'list', roomId: room.roomId });
    if (!answer.ok || room.roomId !== roomId) return; // 답을 기다리는 사이에 방이 바뀌었을 수 있다.
    ({ letters, demo } = answer);
    draw();
    deliver();
  }

  function draw() {
    mailbox ??= Mailbox.create({ css, onPost: post, onFill: fill, onDiscard: discard });
    mailbox.render({
      letters,
      demo,
      now: Date.now(),
      draft: { to: Zeta.partner() || Zeta.roomName(), scene: Zeta.scene() },
      anchor: Zeta.anchor(),
    });
  }

  function hide() {
    mailbox?.remove();
    mailbox = null;
  }

  function post(draft) {
    return ask({ type: 'post', draft: { ...draft, roomName: Zeta.roomName() } });
  }

  // 채우기만 한다. 보내기는 유저가 누른다.
  async function fill(letter) {
    const text = Letter.compose(letter, Date.now());
    const typed = Zeta.input()?.value.trim();
    if (typed && typed !== text) {
      return { ok: false, error: '입력창에 쓰던 글이 있어요. 보내거나 지운 뒤 다시 눌러 주세요.' };
    }
    if (!Zeta.fill(text)) {
      return { ok: false, error: '입력창을 찾지 못했어요.' };
    }
    if (!filledAfter.has(letter.id)) filledAfter.set(letter.id, Zeta.lastKey());
    mailbox.notify('입력창에 넣었어요. 읽어 보고 보내기를 눌러 주세요.');
    return ask({ type: 'filled', id: letter.id });
  }

  function discard(letter) {
    return ask({ type: 'discard', id: letter.id });
  }

  // 입력창에 넣은 적이 있는 편지만 대화에서 찾는다.
  // 같은 글을 두 번 부치면 지난번 편지를 이번 편지로 잘못 알아볼 수 있다.
  function deliver() {
    for (const letter of letters) {
      if (!letter.filledAt || letter.reply) continue;
      const { sent, reply } = Zeta.trace(letter, filledAfter.get(letter.id));
      if (sent && !letter.readAt) {
        ask({ type: 'read', id: letter.id });
      } else if (reply) {
        ask({ type: 'reply', id: letter.id, reply });
        mailbox.notify('첫 반응을 편지함에 남겼어요.');
      }
    }
  }

  function onVisible() {
    if (!document.hidden) refresh();
  }

  function onResize() {
    if (mailbox) draw();
  }

  // 확장을 새로 고치면 이미 열려 있던 대화창의 스크립트는 연결이 끊긴 채 남는다.
  function stop() {
    unwatch();
    clearInterval(clock);
    removeEventListener('resize', onResize);
    document.removeEventListener('visibilitychange', onVisible);
    hide();
  }

  const unwatch = Zeta.watch(refresh);
  const clock = setInterval(refresh, 30_000);
  addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', onVisible);
  chrome.storage.onChanged.addListener(refresh);
  await refresh();

  function connected() {
    return Boolean(chrome.runtime?.id);
  }

  async function ask(message) {
    try {
      return (await chrome.runtime.sendMessage(message)) ?? { ok: false, error: '답을 받지 못했어요.' };
    } catch {
      return { ok: false, error: '확장과 연결이 끊겼어요. 새로고침해 주세요.' };
    }
  }
})();
