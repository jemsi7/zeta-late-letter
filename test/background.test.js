process.env.TZ = 'Asia/Seoul';

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const DAY = 24 * 60 * 60 * 1000;
const MONDAY_NIGHT = new Date('2026-12-21T22:00:00+09:00').getTime();
const THURSDAY_NIGHT = MONDAY_NIGHT + 3 * DAY;
const ROOM_A = 'aaaaaaaa-1111-4111-8111-111111111111';
const ROOM_B = 'bbbbbbbb-2222-4222-8222-222222222222';
const urlOf = (roomId) => `https://zeta-ai.io/ko/rooms/${roomId}`;
const draft = { to: '서윤', body: '그날 먼저 가서 미안해.', scene: '서윤이 문을 닫았다.', roomName: '소꿉친구' };

const sourceOf = (name) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8');
const copy = (value) => JSON.parse(JSON.stringify(value)); // 크롬처럼 값만 주고받는다
const settle = () => new Promise((resolve) => { setImmediate(resolve); });

function fakeEvent() {
  const listeners = [];
  return {
    addListener: (listener) => listeners.push(listener),
    fire: (...args) => listeners.map((listener) => listener(...args)),
  };
}

// background.js를 그대로 실행하고, 크롬이 해 주는 일만 흉내 낸다.
function startWorker({ store = {}, now = MONDAY_NIGHT } = {}) {
  const worker = { store: copy(store), now, badge: null, alarms: {}, failGet: null, failSet: null };
  const events = {
    message: fakeEvent(), installed: fakeEvent(), startup: fakeEvent(), alarm: fakeEvent(), changed: fakeEvent(),
  };
  const chrome = {
    runtime: { onMessage: events.message, onInstalled: events.installed, onStartup: events.startup },
    storage: {
      onChanged: events.changed,
      local: {
        async get(defaults) {
          if (worker.failGet) throw new Error(worker.failGet);
          return copy({ ...defaults, ...worker.store });
        },
        async set(items) {
          if (worker.failSet) throw new Error(worker.failSet);
          const before = JSON.stringify(worker.store);
          worker.store = { ...worker.store, ...copy(items) };
          if (JSON.stringify(worker.store) !== before) events.changed.fire({}, 'local');
        },
      },
    },
    alarms: {
      onAlarm: events.alarm,
      create: async (name, { when }) => { worker.alarms[name] = when; },
      clear: async (name) => delete worker.alarms[name],
    },
    action: {
      setBadgeText: async ({ text }) => { worker.badge = text; },
      setBadgeBackgroundColor: async ({ color }) => { worker.badgeColor = color; },
    },
  };

  let ids = 0;
  const scope = vm.createContext({
    chrome,
    crypto: { randomUUID: () => `letter-${ids += 1}` },
    Date: class extends Date { static now() { return worker.now; } },
    importScripts: (name) => vm.runInContext(sourceOf(name), scope),
  });
  vm.runInContext(sourceOf('background.js'), scope);

  worker.send = async (message, url = urlOf(ROOM_A)) => {
    const answer = await new Promise((resolve) => {
      const sender = url ? { tab: { url } } : {};
      assert.deepEqual(events.message.fire(message, sender, resolve), [true]);
    });
    await settle();
    return copy(answer);
  };
  worker.post = (roomId = ROOM_A) => worker.send({ type: 'post', draft }, urlOf(roomId));
  worker.fire = async (name) => { events[name].fire({}); await settle(); };
  worker.travelTo = async (time) => {
    worker.now = time;
    for (const [name, when] of Object.entries(worker.alarms)) {
      if (when > time) continue;
      delete worker.alarms[name];
      events.alarm.fire({ name });
    }
    await settle();
  };
  return worker;
}

test('언어 표시가 있든 없든, 물음표와 샵이 붙든 탭 주소에서 방을 알아낸다', async () => {
  const worker = startWorker();
  const bare = `https://zeta-ai.io/rooms/${ROOM_A}`;
  const korean = urlOf(ROOM_A);
  const cases = [
    [bare, bare],
    [korean, korean],
    [`https://zeta-ai.io/ja/rooms/${ROOM_A}`, `https://zeta-ai.io/ja/rooms/${ROOM_A}`],
    [`${korean}?from=home`, korean],
    [`${korean}#last`, korean],
    [`${bare}?from=home&x=1#last`, bare],
  ];
  for (const [url, roomUrl] of cases) {
    assert.deepEqual(await worker.send({ type: 'room' }, url), { ok: true, room: { roomId: ROOM_A, roomUrl } });
  }
});

test('방이 아닌 곳에서는 방이 null이다', async () => {
  const worker = startWorker();
  const places = [
    null, // 팝업에는 탭이 없다
    'https://zeta-ai.io/ko',
    'https://zeta-ai.io/ko/rooms/',
    'https://zeta-ai.io/ko/rooms/short-id',
    `https://zeta-ai.io/ko/plots/${ROOM_A}`,
    `http://zeta-ai.io/ko/rooms/${ROOM_A}`,
    `https://zeta-ai.io.example.com/ko/rooms/${ROOM_A}`,
    `https://example.com/?next=https://zeta-ai.io/ko/rooms/${ROOM_A}`,
  ];
  for (const url of places) {
    assert.deepEqual(await worker.send({ type: 'room' }, url), { ok: true, room: null }, url);
  }
});

test('편지를 부치면 방 주소와 함께 저장하고 그 편지를 돌려준다', async () => {
  const worker = startWorker();
  const answer = await worker.send({ type: 'post', draft }, `${urlOf(ROOM_A)}?from=home#last`);
  assert.deepEqual(answer, {
    ok: true,
    letter: {
      id: 'letter-1',
      roomId: ROOM_A,
      roomUrl: urlOf(ROOM_A),
      ...draft,
      sentAt: MONDAY_NIGHT,
      arriveAt: THURSDAY_NIGHT,
      filledAt: null,
      readAt: null,
      reply: null,
    },
  });
  assert.deepEqual(worker.store.letters, [answer.letter]);
});

test('같은 방에 전하지 않은 편지가 있으면 도착한 뒤에도 또 부칠 수 없다', async () => {
  const worker = startWorker();
  const refused = { ok: false, error: '아직 전하지 않은 편지가 있어요.' };
  await worker.post();
  assert.deepEqual(await worker.post(), refused);
  await worker.travelTo(THURSDAY_NIGHT);
  assert.deepEqual(await worker.post(), refused);
  assert.equal(worker.store.letters.length, 1);
});

test('읽었거나 버린 뒤에는 같은 방에 다시 부칠 수 있다', async () => {
  const worker = startWorker();
  await worker.post();
  await worker.travelTo(THURSDAY_NIGHT);
  await worker.send({ type: 'read', id: 'letter-1' });
  assert.equal((await worker.post()).ok, true);
  await worker.travelTo(THURSDAY_NIGHT + 3 * DAY);
  await worker.send({ type: 'discard', id: 'letter-2' });
  assert.equal((await worker.post()).ok, true);
});

test('다른 방에서 동시에 부친 두 통은 모두 남는다', async () => {
  const worker = startWorker();
  const answers = await Promise.all([worker.post(ROOM_A), worker.post(ROOM_B)]);
  assert.deepEqual(answers.map((answer) => answer.ok), [true, true]);
  assert.deepEqual(worker.store.letters.map((letter) => letter.roomId).sort(), [ROOM_A, ROOM_B]);
});

test('같은 방에서 동시에 두 번 부치면 한 통만 남는다', async () => {
  const worker = startWorker();
  const answers = await Promise.all([worker.post(), worker.post()]);
  assert.deepEqual(answers.map((answer) => answer.ok), [true, false]);
  assert.equal(worker.store.letters.length, 1);
});

test('부칠 수 없는 편지는 까닭을 돌려주고 저장하지 않는다', async () => {
  const worker = startWorker();
  const post = (changes, url) => worker.send({ type: 'post', draft: { ...draft, ...changes } }, url);
  assert.deepEqual(await post({ body: ' \n ' }), { ok: false, error: '편지가 비어 있어요.' });
  assert.deepEqual(await post({ body: '가'.repeat(501) }), { ok: false, error: '편지는 500자까지 쓸 수 있어요.' });
  assert.deepEqual(await post({}, 'https://zeta-ai.io/ko'), { ok: false, error: '대화방을 찾지 못했어요.' });
  assert.deepEqual(await worker.send({ type: 'post' }), { ok: false, error: '편지가 비어 있어요.' });
  assert.deepEqual(worker.store, {});
});

test('목록은 새 편지부터 주고, 방을 말하면 그 방 편지만 준다', async () => {
  const worker = startWorker();
  await worker.post(ROOM_A);
  worker.now += DAY;
  await worker.post(ROOM_B);
  const idsOf = async (message) => (await worker.send(message)).letters.map((letter) => letter.id);
  assert.deepEqual(await idsOf({ type: 'list' }), ['letter-2', 'letter-1']);
  assert.deepEqual(await idsOf({ type: 'list', roomId: ROOM_A }), ['letter-1']);
  assert.deepEqual(await idsOf({ type: 'list', roomId: 'nowhere' }), []);

  worker.store.letters.reverse();
  assert.deepEqual(await idsOf({ type: 'list' }), ['letter-2', 'letter-1']);
});

test('처음에는 빈 목록과 꺼진 시연 스위치를 준다', async () => {
  assert.deepEqual(await startWorker().send({ type: 'list' }), { ok: true, letters: [], demo: false });
});

test('읽은 시각은 처음 한 번만 적는다', async () => {
  const worker = startWorker();
  await worker.post();
  await worker.travelTo(THURSDAY_NIGHT);
  assert.deepEqual(await worker.send({ type: 'read', id: 'letter-1' }), { ok: true });
  worker.now += DAY;
  assert.deepEqual(await worker.send({ type: 'read', id: 'letter-1' }), { ok: true });
  assert.equal(worker.store.letters[0].readAt, THURSDAY_NIGHT);
});

test('입력창에 넣은 시각도 처음 한 번만 적는다', async () => {
  const worker = startWorker();
  await worker.post();
  await worker.travelTo(THURSDAY_NIGHT);
  assert.deepEqual(await worker.send({ type: 'filled', id: 'letter-1' }), { ok: true });
  worker.now += DAY;
  assert.deepEqual(await worker.send({ type: 'filled', id: 'letter-1' }), { ok: true });
  assert.equal(worker.store.letters[0].filledAt, THURSDAY_NIGHT);
  assert.equal(worker.store.letters[0].readAt, null);
});

test('첫 반응은 한 번만 적고 1000자에서 자른다', async () => {
  const worker = startWorker();
  const reply = (text) => worker.send({ type: 'reply', id: 'letter-1', reply: text });
  await worker.post();
  assert.deepEqual(await reply(''), { ok: true });
  assert.equal(worker.store.letters[0].reply, null);
  assert.deepEqual(await reply('가'.repeat(1001)), { ok: true });
  assert.equal(worker.store.letters[0].reply, '가'.repeat(1000));
  assert.deepEqual(await reply('나중에 온 말'), { ok: true });
  assert.equal(worker.store.letters[0].reply, '가'.repeat(1000));
});

test('읽음과 첫 반응을 동시에 보내도 둘 다 남는다', async () => {
  const worker = startWorker();
  await worker.post();
  await Promise.all([
    worker.send({ type: 'read', id: 'letter-1' }),
    worker.send({ type: 'reply', id: 'letter-1', reply: '이제 왔네.' }),
  ]);
  const [letter] = worker.store.letters;
  assert.equal(letter.readAt, MONDAY_NIGHT);
  assert.equal(letter.reply, '이제 왔네.');
});

test('기다리는 편지는 버릴 수 없고, 도착하면 버릴 수 있다', async () => {
  const worker = startWorker();
  await worker.post();
  await worker.travelTo(THURSDAY_NIGHT - 1);
  assert.deepEqual(await worker.send({ type: 'discard', id: 'letter-1' }), {
    ok: false, error: '부친 편지는 되찾을 수 없어요.',
  });
  assert.equal(worker.store.letters.length, 1);
  await worker.travelTo(THURSDAY_NIGHT);
  assert.deepEqual(await worker.send({ type: 'discard', id: 'letter-1' }), { ok: true });
  assert.deepEqual(worker.store.letters, []);
});

test('버릴 때 다른 편지는 건드리지 않는다', async () => {
  const worker = startWorker();
  await worker.post(ROOM_A);
  await worker.post(ROOM_B);
  await worker.travelTo(THURSDAY_NIGHT);
  await worker.send({ type: 'discard', id: 'letter-1' });
  assert.deepEqual(worker.store.letters.map((letter) => letter.id), ['letter-2']);
});

test('없는 편지를 읽거나 적거나 버리려 하면 찾지 못했다고 답한다', async () => {
  const worker = startWorker();
  for (const type of ['read', 'reply', 'discard']) {
    assert.deepEqual(await worker.send({ type, id: 'gone', reply: '응' }), { ok: false, error: '편지를 찾지 못했어요.' });
  }
});

test('시연 스위치는 저장된 편지의 날짜를 바꾸지 않는다', async () => {
  const worker = startWorker();
  const { letter } = await worker.post();
  assert.deepEqual(await worker.send({ type: 'demo', on: true }, null), { ok: true });
  assert.deepEqual(await worker.send({ type: 'list' }), { ok: true, letters: [letter], demo: true });
  assert.deepEqual(await worker.send({ type: 'demo', on: false }, null), { ok: true });
  assert.deepEqual(await worker.send({ type: 'list' }), { ok: true, letters: [letter], demo: false });
});

test('부치면 배지는 비어 있고 도착 시각에 알람이 걸린다', async () => {
  const worker = startWorker();
  await worker.post();
  assert.equal(worker.badge, '');
  assert.equal(worker.badgeColor, '#E5484D');
  assert.deepEqual(worker.alarms, { arrival: THURSDAY_NIGHT });
});

test('알람이 울리면 배지만 1로 바뀌고 편지는 그대로다', async () => {
  const worker = startWorker();
  await worker.post();
  const before = copy(worker.store);
  await worker.travelTo(THURSDAY_NIGHT);
  assert.equal(worker.badge, '1');
  assert.deepEqual(worker.alarms, {});
  assert.deepEqual(worker.store, before);
});

test('두 통이면 먼저 올 편지에 알람을 걸고, 오고 나면 다음 편지에 다시 건다', async () => {
  const worker = startWorker();
  await worker.post(ROOM_A);
  worker.now += DAY;
  await worker.post(ROOM_B);
  assert.deepEqual(worker.alarms, { arrival: THURSDAY_NIGHT });
  await worker.travelTo(THURSDAY_NIGHT);
  assert.equal(worker.badge, '1');
  assert.deepEqual(worker.alarms, { arrival: THURSDAY_NIGHT + DAY });
  await worker.travelTo(THURSDAY_NIGHT + DAY);
  assert.equal(worker.badge, '2');
  assert.deepEqual(worker.alarms, {});
});

test('읽거나 버리면 배지에서 빠진다', async () => {
  const worker = startWorker();
  await worker.post(ROOM_A);
  await worker.post(ROOM_B);
  await worker.travelTo(THURSDAY_NIGHT);
  assert.equal(worker.badge, '2');
  await worker.send({ type: 'read', id: 'letter-1' });
  assert.equal(worker.badge, '1');
  await worker.send({ type: 'discard', id: 'letter-2' });
  assert.equal(worker.badge, '');
  assert.deepEqual(worker.alarms, {});
});

test('시연 스위치를 켜면 배지에 세고 알람을 지우며, 끄면 원래대로 돌아온다', async () => {
  const worker = startWorker();
  await worker.post();
  await worker.send({ type: 'demo', on: true }, null);
  assert.equal(worker.badge, '1');
  assert.deepEqual(worker.alarms, {});
  await worker.send({ type: 'demo', on: false }, null);
  assert.equal(worker.badge, '');
  assert.deepEqual(worker.alarms, { arrival: THURSDAY_NIGHT });
});

test('시연 중에 부친 편지는 바로 배지에 뜨고, 읽거나 버릴 수 있다', async () => {
  const worker = startWorker({ store: { settings: { demo: true } } });
  await worker.post(ROOM_A);
  await worker.post(ROOM_B);
  assert.equal(worker.badge, '2');
  await worker.send({ type: 'read', id: 'letter-1' });
  assert.equal(worker.badge, '1');
  assert.deepEqual(await worker.send({ type: 'discard', id: 'letter-2' }), { ok: true });
  assert.equal(worker.badge, '');
  await worker.send({ type: 'demo', on: false }, null);
  assert.equal(worker.badge, '');
  assert.deepEqual(worker.alarms, {}); // 읽은 편지에는 알람을 다시 걸지 않는다
});

test('설치하거나 브라우저를 켜면 꺼져 있던 동안 온 편지를 배지에 맞춘다', async () => {
  const before = startWorker();
  await before.post(ROOM_A);
  before.now += 2 * DAY;
  await before.post(ROOM_B);
  for (const event of ['installed', 'startup']) {
    const worker = startWorker({ store: before.store, now: THURSDAY_NIGHT });
    await worker.fire(event);
    assert.equal(worker.badge, '1', event);
    assert.deepEqual(worker.alarms, { arrival: THURSDAY_NIGHT + 2 * DAY }, event);
  }
});

test('모르는 요청에도 답한다', async () => {
  const worker = startWorker();
  for (const message of [{ type: 'steal' }, {}, null, undefined]) {
    assert.deepEqual(await worker.send(message), { ok: false, error: '모르는 요청이에요.' });
  }
});

test('저장소가 실패하면 그 까닭을 그대로 돌려준다', async () => {
  const worker = startWorker();
  worker.failGet = 'IO error';
  assert.deepEqual(await worker.send({ type: 'list' }), { ok: false, error: 'IO error' });
  worker.failGet = null;
  worker.failSet = 'QUOTA_BYTES quota exceeded';
  assert.deepEqual(await worker.post(), { ok: false, error: 'QUOTA_BYTES quota exceeded' });
  assert.deepEqual(await worker.send({ type: 'demo', on: true }), { ok: false, error: 'QUOTA_BYTES quota exceeded' });
});

test('한 번 실패해도 다음 편지는 부칠 수 있다', async () => {
  const worker = startWorker();
  worker.failSet = 'IO error';
  assert.equal((await worker.post()).ok, false);
  worker.failSet = null;
  assert.equal((await worker.post()).ok, true);
  assert.equal(worker.store.letters.length, 1);
});
