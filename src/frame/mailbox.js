// 우체통 화면. 받은 값을 그리기만 하고 저장소나 제타를 모른다.
(() => {
  const NOTICE_MS = 4000;
  const DATE = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' });

  // innerHTML에는 여기 적힌 그림만 넣는다. 편지와 이름은 언제나 글자로만 붙인다.
  const ICONS = {
    empty: `<svg viewBox="0 0 24 24"><path d="M3 17v-5.75a4.25 4.25 0 0 1 8.5 0V17M7.25 7h9.25a4.5 4.5 0 0 1 4.5 4.5V17H3"/>
      <path d="M12 17v3.5M5.9 11.5h2.7M15.75 11.5V4h3v2.5h-3"/></svg>`,
    waiting: `<svg viewBox="0 0 24 24"><rect x="3" y="5.5" width="18" height="13" rx="1.75"/>
      <path d="m3.6 6.8 8.4 6.4 8.4-6.4"/><circle class="seal" cx="12" cy="13" r="3.1"/></svg>`,
    arrived: `<svg viewBox="0 0 24 24"><path d="M3 10.5 12 4l9 6.5"/><path class="note" d="M6.5 7h11v9h-11z"/>
      <path class="pocket" d="M3 10.5v8a1.75 1.75 0 0 0 1.75 1.75h14.5A1.75 1.75 0 0 0 21 18.5v-8l-9 6z"/></svg>`,
    close: '<svg viewBox="0 0 24 24"><path d="m7 7 10 10M17 7 7 17"/></svg>',
    envelope: `<svg viewBox="0 0 184 120"><rect class="back" x="1" y="1" width="182" height="118" rx="5"/>
      <path class="fold" d="m3 117 66-57M181 117l-66-57"/>
      <path class="flap" d="M5 1h174a4 4 0 0 1 2.6 7L97 73.5a8 8 0 0 1-10 0L2.4 8A4 4 0 0 1 5 1z"/>
      <circle class="seal" cx="92" cy="72" r="14"/><circle class="ring" cx="92" cy="72" r="9.5"/></svg>`,
  };

  function h(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'll') node.dataset.ll = value;
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  }

  function icon(name) {
    const box = h('span', { className: `icon ${name}`, 'aria-hidden': 'true' });
    box.innerHTML = ICONS[name];
    return box;
  }

  const when = (ms) => `${DATE.format(ms)} ${Letter.dayPart(ms)}`;

  // 펼친 편지 한 장. 도착한 편지와 편지함이 같이 쓴다.
  function paper(letter, props) {
    return h('article', { className: 'paper', ...props },
      h('p', { className: 'salute' }, `${letter.to}에게`),
      h('p', { className: 'text' }, letter.body),
      h('p', { className: 'date' }, `${when(letter.sentAt)}에 부쳤어요.`));
  }

  function sealedScreen({ letter, arrival }) {
    return h('div', { ll: 'sealed', className: 'sealed' },
      icon('envelope'),
      h('p', { className: 'lead' }, `${arrival}에 도착해요.`),
      h('p', { className: 'hint' }, `그때까지 ${letter.to}${Letter.josa(letter.to, '은', '는')} 편지가 오는 줄 몰라요.`));
  }

  function historyScreen({ read }) {
    if (!read.length) return h('p', { ll: 'history', className: 'none' }, '아직 전한 편지가 없어요.');
    return h('ol', { ll: 'history', className: 'history' }, ...read.map((letter) => h('li', { ll: 'item' },
      paper(letter),
      h('p', { className: 'hint' }, `${when(letter.readAt)}에 읽었어요.`),
      h('p', { ll: 'reply', className: letter.reply ? 'reply' : 'hint' },
        letter.reply || '첫 반응을 아직 받아 적지 못했어요.'))));
  }

  // 지금 탭에 보일 값만 추린다. 이 값이 그대로면 다시 그리지 않는다.
  function viewOf({ letters, now, demo }, tab) {
    const inState = (state) => letters.filter((letter) => Letter.stateOf(letter, now, demo) === state);
    const [letter] = [...inState('arrived'), ...inState('waiting')];
    const state = letter ? Letter.stateOf(letter, now, demo) : 'empty';
    return {
      tab,
      state,
      arrival: state === 'waiting' ? Letter.arrivalText(letter, now) : '',
      early: state === 'arrived' && now < letter.arriveAt, // 시연 스위치로 일찍 열었다
      count: Letter.arrivedCount(letters, now, demo),
      letter: tab === 'letter' ? letter : null,
      read: tab === 'box' ? inState('read').sort((a, b) => b.readAt - a.readAt) : null,
    };
  }

  function create({ css, onPost, onFill, onDiscard }) {
    let data = null; // render가 마지막으로 받은 값
    let view = null; // 지금 그려져 있는 값
    let tab = 'letter';
    let timer = 0;
    const edited = new Set(); // 유저가 고친 칸은 draft로 덮지 않는다

    const to = h('input', { ll: 'to', name: 'to', maxLength: Letter.LIMIT.to, autocomplete: 'off', oninput: edit });
    const scene = h('input', { ll: 'scene', name: 'scene', maxLength: Letter.LIMIT.scene, autocomplete: 'off',
      placeholder: '비워 두어도 돼요.', oninput: edit });
    const body = h('textarea', { ll: 'body', rows: 6, spellcheck: false, 'aria-label': '편지 본문',
      placeholder: '하고 싶은 말을 적어 주세요.', oninput: measure });
    const count = h('p', { ll: 'count', className: 'count' });
    const post = h('button', { ll: 'post', type: 'button', className: 'primary', onclick: send }, '부치기');
    const sheet = h('div', { className: 'paper sheet' },
      h('label', {}, h('span', {}, '받는 사람'), to),
      body,
      count,
      h('label', {}, h('span', {}, '지금 장면'), scene));

    const notice = h('p', { ll: 'notice', className: 'notice', role: 'status' });
    const open = h('button', { ll: 'open', type: 'button', className: 'open', 'aria-expanded': 'false', onclick: toggle });
    const tabs = h('div', { className: 'tabs', role: 'tablist', onkeydown: moveTab },
      h('button', { ll: 'tab-letter', type: 'button', role: 'tab', value: 'letter', onclick: pickTab }, '편지'),
      h('button', { ll: 'tab-box', type: 'button', role: 'tab', value: 'box', onclick: pickTab }, '편지함'));
    const page = h('div', { className: 'page', role: 'tabpanel' });
    const foot = h('fieldset', { className: 'foot' });
    const panel = h('section', { ll: 'panel', className: 'panel', role: 'dialog', 'aria-label': '우체통', tabIndex: -1, hidden: true },
      h('header', {}, tabs,
        h('button', { ll: 'close', type: 'button', className: 'close', 'aria-label': '닫기', onclick: close }, icon('close'))),
      page,
      foot);
    const stage = h('div', { className: 'stage', hidden: true }, open, panel, notice);

    const host = h('div', { id: 'zeta-late-letter' });
    const root = host.attachShadow({ mode: 'open' });
    const style = new CSSStyleSheet();
    style.replaceSync(css);
    root.adoptedStyleSheets = [style];
    root.append(stage);
    for (const type of ['keydown', 'keyup', 'keypress']) {
      root.addEventListener(type, (event) => event.stopPropagation());
    }
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.isComposing) close();
    });
    document.body.append(host);
    measure();

    function edit(event) {
      edited.add(event.target);
    }

    function measure() {
      const { length } = [...body.value.trim()]; // Letter처럼 글자로 센다. 이모지도 한 글자
      count.textContent = `${length}/${Letter.LIMIT.body}`;
      count.classList.toggle('over', length > Letter.LIMIT.body);
      post.disabled = !length || length > Letter.LIMIT.body;
    }

    function prefill() {
      for (const field of [to, scene]) {
        if (edited.has(field) || field === root.activeElement) continue;
        if (field === to && to.value && body.value.trim()) continue; // 쓰기 시작한 편지의 받는 사람은 그대로 둔다
        field.value = data.draft[field.name];
      }
    }

    function say(text, ms) {
      clearTimeout(timer);
      timer = ms ? setTimeout(say, ms, '') : 0;
      notice.textContent = text;
    }

    // 답이 올 때까지 단추를 잠근다. 잠긴 단추는 초점을 잃으니 그동안 패널이 맡는다.
    async function ask(button, action, value) {
      say('');
      panel.focus();
      foot.disabled = true;
      const result = await action(value).catch(() => ({ ok: false }));
      foot.disabled = false;
      if (result.ok) return true;
      say(result.error || '잠시 뒤에 다시 해 주세요.');
      if (root.activeElement === panel) button.focus();
      return false;
    }

    async function send() {
      if (!await ask(post, onPost, { to: to.value, body: body.value, scene: scene.value })) return;
      body.value = '';
      edited.clear();
      measure();
      prefill();
      close();
    }

    async function fill(event) {
      if (await ask(event.currentTarget, onFill, view.letter)) close();
    }

    // 사흘을 기다린 편지라 한 번 더 묻는다. 두 번 누르기나 꾹 누른 엔터 한 번으로 버려지지도 않게 한다.
    function discard(event) {
      const button = event.currentTarget;
      if (event.detail > 1) return;
      if (button.textContent === '버리기') button.textContent = '정말 버리기';
      else ask(button, onDiscard, view.letter);
    }

    function letterScreen() {
      if (view.state === 'waiting') return [sealedScreen(view)];
      if (view.state === 'arrived') {
        return [paper(view.letter, { ll: 'letter' }),
          h('p', { className: 'hint' }, view.early
            ? '시연 중이라 사흘 전에 부친 편지로 넣어요. 보내기는 직접 눌러 주세요.'
            : '입력창에 넣은 뒤 보내기는 직접 눌러 주세요.'),
          h('button', { ll: 'discard', type: 'button', className: 'quiet', onclick: discard,
            onkeydown: (event) => { if (event.repeat) event.preventDefault(); },
            onblur: (event) => { event.currentTarget.textContent = '버리기'; } }, '버리기'),
          h('button', { ll: 'fill', type: 'button', className: 'primary', onclick: fill }, '입력창에 넣기')];
      }
      return [sheet, h('p', { className: 'hint' }, '사흘 뒤에 도착해요. 지금 장면도 함께 전해요. 부치면 고칠 수 없어요.'), post];
    }

    function drawButton() {
      const label = {
        empty: '우체통, 편지 쓰기',
        waiting: `우체통, ${view.arrival} 도착`,
        arrived: `우체통, 도착한 편지 ${view.count}통`,
      }[view.state];
      if (open.getAttribute('aria-label') === label) return;
      open.setAttribute('aria-label', label);
      open.replaceChildren(icon(view.state));
      if (view.state === 'waiting') open.append(h('span', { className: 'tag' }, `${view.arrival} 도착`));
      if (view.state === 'arrived') {
        open.append(h('span', { className: 'tag' }, '편지가 도착했어요'),
          h('span', { ll: 'badge', className: 'badge' }, String(view.count)));
      }
    }

    // 자주 불리므로 보이는 값이 달라졌을 때만 다시 그린다. 쓰던 칸의 초점과 커서도 그래서 남는다.
    function draw() {
      const next = viewOf(data, tab);
      if (JSON.stringify(next) === JSON.stringify(view)) return;
      view = next;
      if (host.dataset.state !== view.state) {
        host.dataset.state = view.state;
        say(''); // 앞 상태의 안내는 이제 맞지 않는다
      }
      drawButton();
      for (const button of tabs.children) button.setAttribute('aria-selected', button.value === tab);
      const hadFocus = [page, foot].some((part) => part.contains(root.activeElement));
      const [content, ...actions] = tab === 'box' ? [historyScreen(view)] : letterScreen();
      page.replaceChildren(content);
      foot.replaceChildren(...actions);
      if (hadFocus) panel.focus();
    }

    function pickTab(event) {
      tab = event.currentTarget.value;
      draw();
      page.scrollTop = 0;
    }

    function moveTab(event) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const other = [...tabs.children].find((button) => button.value !== tab);
      other.focus();
      other.click();
    }

    function toggle() {
      if (!panel.hidden) return close();
      tab = 'letter';
      draw();
      panel.hidden = false;
      open.setAttribute('aria-expanded', 'true');
      foot.before(notice);
      if (view.state === 'empty') body.focus();
    }

    function close() {
      if (panel.hidden) return;
      if (panel.contains(root.activeElement)) open.focus();
      panel.hidden = true;
      open.setAttribute('aria-expanded', 'false');
      if (!timer) say('');
      stage.append(notice);
    }

    function render(props) {
      data = props;
      stage.style.setProperty('--right', `${data.anchor.right}px`);
      stage.style.setProperty('--bottom', `${data.anchor.bottom}px`);
      prefill();
      draw();
      stage.hidden = false;
    }

    function remove() {
      clearTimeout(timer);
      host.remove();
    }

    return { render, notify: (text) => say(text, NOTICE_MS), close, remove };
  }

  globalThis.Mailbox = { create };
})();
