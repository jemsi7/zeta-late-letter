importScripts('letter.js');

const ROOM_URL = /^https:\/\/zeta-ai\.io\/(?:[a-z]{2}\/)?rooms\/([0-9a-f-]{36})/i;
const ALARM = 'arrival';
const BADGE_COLOR = '#E5484D';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  answer(message, sender).then(sendResponse);
  return true; // 이 값을 돌려줘야 크롬이 나중에 오는 답을 기다린다.
});

chrome.runtime.onInstalled.addListener(refresh);
chrome.runtime.onStartup.addListener(refresh);
chrome.alarms.onAlarm.addListener(refresh);
chrome.storage.onChanged.addListener(refresh);

async function answer(message, sender) {
  try {
    const result = await handle(message, sender);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, error: error.message };
  }
}

function handle(message, sender) {
  switch (message?.type) {
    case 'room': return { room: roomOf(sender) };
    case 'list': return list(message.roomId);
    case 'post': return inOrder(() => post(message.draft, sender));
    case 'filled': return inOrder(() => stamp(message.id, 'filledAt'));
    case 'read': return inOrder(() => stamp(message.id, 'readAt'));
    case 'reply': return inOrder(() => reply(message.id, message.reply));
    case 'discard': return inOrder(() => discard(message.id));
    case 'demo': return inOrder(() => setDemo(message.on));
    default: throw new Error('모르는 요청이에요.');
  }
}

// 두 탭이 함께 읽고 고쳐 쓰면 한쪽 편지가 사라진다. 그래서 쓰는 일은 한 줄로 세운다.
let queue = Promise.resolve();

function inOrder(write) {
  const result = queue.then(write);
  queue = result.catch(() => {}); // 하나가 실패해도 다음 차례는 와야 한다.
  return result;
}

// 대화창은 다른 주소의 프레임이라 스스로는 방을 모른다. 탭 주소에서 읽는다.
function roomOf(sender) {
  const match = sender.tab?.url?.match(ROOM_URL);
  return match ? { roomId: match[1], roomUrl: match[0] } : null;
}

async function list(roomId) {
  const { letters, demo } = await load();
  const chosen = letters.filter((letter) => !roomId || letter.roomId === roomId);
  chosen.sort((a, b) => b.sentAt - a.sentAt);
  return { letters: chosen, demo };
}

async function post(draft, sender) {
  const letter = Letter.create({ ...draft, ...roomOf(sender), id: crypto.randomUUID(), now: Date.now() });
  const { letters } = await load();
  if (letters.some((other) => other.roomId === letter.roomId && !other.readAt)) {
    throw new Error('아직 전하지 않은 편지가 있어요.');
  }
  await chrome.storage.local.set({ letters: [letter, ...letters] });
  return { letter };
}

// 처음 한 번만 적는다.
async function stamp(id, field) {
  const { letters } = await load();
  const letter = findLetter(letters, id);
  letter[field] ??= Date.now();
  await chrome.storage.local.set({ letters });
}

async function reply(id, text) {
  if (!text) return; // 빈 글을 적어 두면 진짜 첫 반응이 들어갈 자리가 없어진다.
  const { letters } = await load();
  const letter = findLetter(letters, id);
  letter.reply ??= [...text].slice(0, Letter.LIMIT.reply).join('');
  await chrome.storage.local.set({ letters });
}

async function discard(id) {
  const { letters, demo } = await load();
  const letter = findLetter(letters, id);
  if (Letter.stateOf(letter, Date.now(), demo) === 'waiting') {
    throw new Error('부친 편지는 되찾을 수 없어요.');
  }
  await chrome.storage.local.set({ letters: letters.filter((other) => other !== letter) });
}

async function setDemo(on) {
  await chrome.storage.local.set({ settings: { demo: Boolean(on) } });
}

async function load() {
  const { letters, settings } = await chrome.storage.local.get({ letters: [], settings: { demo: false } });
  return { letters, demo: settings.demo };
}

function findLetter(letters, id) {
  const letter = letters.find((one) => one.id === id);
  if (!letter) throw new Error('편지를 찾지 못했어요.');
  return letter;
}

// 배지와 알람을 지금 저장된 편지에 맞춘다.
async function refresh() {
  const { letters, demo } = await load();
  const now = Date.now();
  const count = Letter.arrivedCount(letters, now, demo);
  const next = demo ? null : Letter.nextArrival(letters, now);

  chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  chrome.action.setBadgeText({ text: count > 0 ? String(count) : '' });
  if (next === null) {
    chrome.alarms.clear(ALARM);
  } else {
    chrome.alarms.create(ALARM, { when: next });
  }
}
