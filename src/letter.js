// 콘텐츠 스크립트는 파일끼리 전역을 함께 쓴다. 함수로 감싸 Letter 하나만 내놓는다.
(() => {
  const WAIT_DAYS = 3;
  const DAY = 24 * 60 * 60 * 1000;
  const LIMIT = { to: 20, body: 500, scene: 80, reply: 1000 };
  const AGO = { 0: '오늘', 1: '어제', 2: '이틀 전', 3: '사흘 전', 4: '나흘 전', 5: '닷새 전', 6: '엿새 전', 7: '일주일 전' };

  function create({ id, roomId, roomUrl, roomName = '', to = '', body = '', scene = '', now }) {
    const text = body.trim();
    if (!text) throw new Error('편지가 비어 있어요.');
    if ([...text].length > LIMIT.body) throw new Error(`편지는 ${LIMIT.body}자까지 쓸 수 있어요.`);
    if (!roomId) throw new Error('대화방을 찾지 못했어요.');

    return {
      id,
      roomId,
      roomUrl,
      roomName: roomName.trim(),
      to: oneLine(to, LIMIT.to) || oneLine(roomName, LIMIT.to) || '상대',
      body: text,
      scene: oneLine(scene, LIMIT.scene),
      sentAt: now,
      arriveAt: now + WAIT_DAYS * DAY,
      filledAt: null,
      readAt: null,
      reply: null,
    };
  }

  // 이모지가 반으로 잘리지 않게 글자 단위로 자른다. 자른 자리에 남은 빈칸도 없앤다.
  function oneLine(text, limit) {
    const line = text.replace(/[\r\n]+/g, ' ').trim();
    return [...line].slice(0, limit).join('').trim();
  }

  function stateOf(letter, now, demo) {
    if (letter.readAt) return 'read';
    if (demo || now >= letter.arriveAt) return 'arrived';
    return 'waiting';
  }

  function arrivedCount(letters, now, demo) {
    return letters.filter((letter) => stateOf(letter, now, demo) === 'arrived').length;
  }

  function nextArrival(letters, now) {
    const waiting = letters.filter((letter) => stateOf(letter, now, false) === 'waiting');
    if (waiting.length === 0) return null;
    return Math.min(...waiting.map((letter) => letter.arriveAt));
  }

  function arrivalText(letter, now) {
    const daysLeft = daysBetween(now, letter.arriveAt);
    let day = weekday(letter.arriveAt);
    if (daysLeft === 0) day = '오늘';
    if (daysLeft === 1) day = '내일';
    return `${day} ${dayPart(letter.arriveAt)}`;
  }

  function compose(letter, now) {
    // 시연 때는 아직 안 온 편지를 연다. 남은 시간만큼 부친 때를 앞당겨 사흘 전에 부친 것으로 읽히게 한다.
    const sentAt = letter.sentAt - Math.max(0, letter.arriveAt - now);
    const days = daysBetween(sentAt, now);
    const arrival = days < 14 ? '이제야 도착했다' : '오랜만에 열린 우편함에서 나왔다';
    const to = withoutAt(letter.to);
    const scene = withoutAt(letter.scene);

    const sentences = [
      `@내레이터: ${agoText(days)} ${weekday(sentAt)} ${dayPart(sentAt)}에 부친 편지가 ${arrival}.`,
      `편지에는 이렇게 적혀 있다. “${withoutAt(letter.body)}”`,
      `${to}${josa(to, '은', '는')} 이 편지를 지금 처음 읽는다.`,
    ];
    if (scene) sentences.splice(1, 0, `그때 둘의 대화는 “${scene}”에서 멈춰 있었다.`);
    return sentences.join(' ');
  }

  // 제타 대화창은 '@이름:'을 말하는 사람 표시로 읽는다.
  function withoutAt(text) {
    return text.replace(/[@＠]/g, '');
  }

  function contains(text, letter) {
    const screen = squeeze(text);
    const body = squeeze(letter.body);
    if (screen.includes(`적혀있다.“${body}”`)) return true;
    // 유저가 지문을 고쳐 보냈을 때. 짧은 본문은 보통 대화와 겹치기 쉬워서 뺀다.
    return body.length >= 12 && screen.includes(body.slice(0, 30));
  }

  // 화면은 *별표*나 ~물결~을 글꼴로 바꿔 그릴 수 있어서, 견줄 때는 그런 표시도 뺀다.
  function squeeze(text) {
    return withoutAt(text).replace(/[\s*_~`]/g, '');
  }

  function agoText(days) {
    return AGO[days] ?? `${days}일 전`;
  }

  function dayPart(ms) {
    const hour = new Date(ms).getHours();
    if (hour < 6) return '새벽';
    if (hour < 11) return '아침';
    if (hour < 17) return '낮';
    if (hour < 21) return '저녁';
    return '밤';
  }

  function weekday(ms) {
    return `${'일월화수목금토'[new Date(ms).getDay()]}요일`;
  }

  // 달력으로 며칠 차이인지 센다. 월요일 밤에서 금요일 저녁은 만으로 사흘이지만 나흘 차이다.
  // 서머타임이 있는 곳에서는 하루가 23시간이나 25시간일 수 있어 반올림한다.
  function daysBetween(from, to) {
    const startOfDay = (ms) => new Date(ms).setHours(0, 0, 0, 0);
    return Math.round((startOfDay(to) - startOfDay(from)) / DAY);
  }

  function josa(word, a, b) {
    if (!/[가-힣]$/.test(word)) return b;
    // 한글 글자표는 '가각갂…갛'처럼 28자가 한 묶음이고, 묶음의 첫 글자만 받침이 없다.
    const order = word.charCodeAt(word.length - 1) - '가'.charCodeAt(0);
    return order % 28 === 0 ? b : a;
  }

  globalThis.Letter = {
    WAIT_DAYS,
    DAY,
    LIMIT,
    create,
    stateOf,
    arrivedCount,
    nextArrival,
    arrivalText,
    compose,
    contains,
    agoText,
    dayPart,
    josa,
  };
})();
