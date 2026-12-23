process.env.TZ = 'Asia/Seoul';

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import '../src/letter.js';

const { Letter } = globalThis;
const { DAY } = Letter;
const HOUR = DAY / 24;
const at = (text) => new Date(`${text}+09:00`).getTime();
const MONDAY_NIGHT = at('2026-12-21T22:00:00');

const write = (changes) => Letter.create({
  id: 'letter-1',
  roomId: 'room-1',
  roomUrl: 'https://zeta-ai.io/ko/rooms/room-1',
  roomName: '옆집 소꿉친구 서윤',
  to: '서윤',
  body: '그날 먼저 가서 미안해.',
  scene: '서윤이 문을 닫았다.',
  now: MONDAY_NIGHT,
  ...changes,
});

test('약속한 이름만 내놓는다', () => {
  assert.deepEqual(Object.keys(Letter).sort(), [
    'DAY', 'LIMIT', 'WAIT_DAYS', 'agoText', 'arrivalText', 'arrivedCount', 'compose',
    'contains', 'create', 'dayPart', 'josa', 'nextArrival', 'stateOf',
  ]);
  assert.equal(Letter.WAIT_DAYS, 3);
  assert.equal(Letter.DAY, 86_400_000);
  assert.deepEqual(Letter.LIMIT, { to: 20, body: 500, scene: 80, reply: 1000 });
});

test('전역에는 Letter 하나만 남겨 다른 스크립트와 이름이 부딪히지 않는다', () => {
  const page = vm.createContext({});
  const source = readFileSync(new URL('../src/letter.js', import.meta.url), 'utf8');
  vm.runInContext(source, page);
  vm.runInContext('const DAY = 1; const LIMIT = 1; const create = 1;', page);
  assert.deepEqual(Object.keys(page), ['Letter']);
});

test('편지를 만들면 사흘 뒤 도착으로 적고, 읽은 시각과 첫 반응은 비워 둔다', () => {
  assert.deepEqual(write(), {
    id: 'letter-1',
    roomId: 'room-1',
    roomUrl: 'https://zeta-ai.io/ko/rooms/room-1',
    roomName: '옆집 소꿉친구 서윤',
    to: '서윤',
    body: '그날 먼저 가서 미안해.',
    scene: '서윤이 문을 닫았다.',
    sentAt: MONDAY_NIGHT,
    arriveAt: at('2026-12-24T22:00:00'),
    filledAt: null,
    readAt: null,
    reply: null,
  });
});

test('받는 사람, 본문, 장면의 앞뒤 공백을 없앤다', () => {
  const letter = write({ to: '  서윤 ', body: '\n 안녕 \n', scene: ' 비가 온다. ' });
  assert.equal(letter.to, '서윤');
  assert.equal(letter.body, '안녕');
  assert.equal(letter.scene, '비가 온다.');
});

test('받는 사람이 비면 방 이름을 쓴다', () => {
  assert.equal(write({ to: '  ' }).to, '옆집 소꿉친구 서윤');
  assert.equal(write({ to: undefined }).to, '옆집 소꿉친구 서윤');
});

test('받는 사람과 방 이름이 둘 다 비면 상대라고 적는다', () => {
  assert.equal(write({ to: '', roomName: '' }).to, '상대');
  assert.equal(write({ to: ' ', roomName: ' ' }).to, '상대');
  const letter = write({ to: undefined, roomName: undefined });
  assert.equal(letter.to, '상대');
  assert.equal(letter.roomName, '');
});

test('받는 사람은 20자, 장면은 80자에서 자른다', () => {
  assert.equal(write({ to: '가'.repeat(20) }).to, '가'.repeat(20));
  assert.equal(write({ to: '가'.repeat(21) }).to, '가'.repeat(20));
  assert.equal(write({ scene: '나'.repeat(80) }).scene, '나'.repeat(80));
  assert.equal(write({ scene: '나'.repeat(81) }).scene, '나'.repeat(80));
});

test('긴 방 제목을 받는 사람으로 쓸 때도 20자에서 자르고, 방 이름은 그대로 둔다', () => {
  const roomName = '다'.repeat(45);
  const letter = write({ to: '', roomName });
  assert.equal(letter.to, '다'.repeat(20));
  assert.equal(letter.roomName, roomName);
});

test('자른 자리에 빈칸이나 반쪽 이모지를 남기지 않는다', () => {
  assert.equal(write({ to: `${'가'.repeat(19)} 나` }).to, '가'.repeat(19));
  assert.equal(write({ to: `${'가'.repeat(19)}💌💌` }).to, `${'가'.repeat(19)}💌`);
});

test('받는 사람과 장면의 줄바꿈은 빈칸으로 바꾸고, 본문의 줄바꿈은 그대로 둔다', () => {
  const letter = write({ to: '한\n서윤', scene: '비가 온다.\r\n문이 닫힌다.', body: '첫 줄\n둘째 줄' });
  assert.equal(letter.to, '한 서윤');
  assert.equal(letter.scene, '비가 온다. 문이 닫힌다.');
  assert.equal(letter.body, '첫 줄\n둘째 줄');
});

test('장면은 없어도 된다', () => {
  assert.equal(write({ scene: undefined }).scene, '');
});

test('본문이 비었거나 공백뿐이면 만들지 않는다', () => {
  for (const body of ['', ' \n\t ', undefined]) {
    assert.throws(() => write({ body }), { message: '편지가 비어 있어요.' });
  }
});

test('본문은 500자까지 받고 501자부터 거절한다', () => {
  assert.equal(write({ body: '가'.repeat(500) }).body.length, 500);
  assert.equal(write({ body: ` ${'가'.repeat(500)}\n` }).body.length, 500);
  assert.doesNotThrow(() => write({ body: '💌'.repeat(500) }));
  assert.throws(() => write({ body: '가'.repeat(501) }), { message: '편지는 500자까지 쓸 수 있어요.' });
});

test('대화방을 모르면 만들지 않는다', () => {
  for (const roomId of ['', null, undefined]) {
    assert.throws(() => write({ roomId }), { message: '대화방을 찾지 못했어요.' });
  }
});

test('도착 시각이 되는 순간부터 도착한 편지다', () => {
  const letter = write();
  assert.equal(Letter.stateOf(letter, letter.sentAt, false), 'waiting');
  assert.equal(Letter.stateOf(letter, letter.arriveAt - 1, false), 'waiting');
  assert.equal(Letter.stateOf(letter, letter.arriveAt, false), 'arrived');
  assert.equal(Letter.stateOf(letter, letter.arriveAt + 30 * DAY, false), 'arrived');
});

test('시연 스위치를 켜면 기다리던 편지도 도착한 것으로 본다', () => {
  assert.equal(Letter.stateOf(write(), MONDAY_NIGHT, true), 'arrived');
});

test('읽은 편지는 시각이나 스위치와 상관없이 읽은 편지다', () => {
  const letter = { ...write(), readAt: MONDAY_NIGHT + HOUR };
  assert.equal(Letter.stateOf(letter, MONDAY_NIGHT, false), 'read');
  assert.equal(Letter.stateOf(letter, letter.arriveAt, true), 'read');
});

test('컴퓨터 시계가 뒤로 가면 기다리는 중으로 둔다', () => {
  assert.equal(Letter.stateOf(write(), MONDAY_NIGHT - 10 * DAY, false), 'waiting');
});

test('도착했지만 아직 읽지 않은 편지만 센다', () => {
  const now = MONDAY_NIGHT;
  const letters = [
    write({ now }),
    write({ now: now - 3 * DAY }),
    write({ now: now - 5 * DAY }),
    { ...write({ now: now - 9 * DAY }), readAt: now - DAY },
  ];
  assert.equal(Letter.arrivedCount(letters, now, false), 2);
  assert.equal(Letter.arrivedCount(letters, now, true), 3);
  assert.equal(Letter.arrivedCount([], now, false), 0);
});

test('아직 안 온 편지 가운데 가장 이른 도착 시각을 알려 준다', () => {
  const now = MONDAY_NIGHT;
  const letters = [
    write({ now }),
    write({ now: now - DAY }),
    write({ now: now - 4 * DAY }),
    { ...write({ now: now - 2 * DAY }), readAt: now },
  ];
  assert.equal(Letter.nextArrival(letters, now), now + 2 * DAY);
});

test('안 온 편지가 없으면 다음 도착 시각도 없다', () => {
  const letter = write();
  assert.equal(Letter.nextArrival([], MONDAY_NIGHT), null);
  assert.equal(Letter.nextArrival([letter], letter.arriveAt), null);
});

test('도착일이 오늘이면 오늘, 내일이면 내일, 그 밖에는 요일로 말한다', () => {
  const letter = write();
  assert.equal(Letter.arrivalText(letter, at('2026-12-21T22:00:00')), '목요일 밤');
  assert.equal(Letter.arrivalText(letter, at('2026-12-22T22:00:00')), '목요일 밤');
  assert.equal(Letter.arrivalText(letter, at('2026-12-23T22:00:00')), '내일 밤');
  assert.equal(Letter.arrivalText(letter, at('2026-12-24T09:00:00')), '오늘 밤');
});

test('도착일은 24시간이 아니라 달력 날짜로 센다', () => {
  const early = { arriveAt: at('2027-01-01T00:10:00') };
  const late = { arriveAt: at('2026-12-24T23:50:00') };
  assert.equal(Letter.arrivalText(early, at('2026-12-31T23:50:00')), '내일 새벽');
  assert.equal(Letter.arrivalText(late, at('2026-12-23T00:10:00')), '내일 밤');
  assert.equal(Letter.arrivalText(late, at('2026-12-24T00:10:00')), '오늘 밤');
  assert.equal(Letter.arrivalText(late, at('2026-12-22T23:55:00')), '목요일 밤');
});

test('서머타임으로 하루가 23시간인 날에도 내일을 내일이라고 말한다', (t) => {
  process.env.TZ = 'America/New_York';
  t.after(() => { process.env.TZ = 'Asia/Seoul'; });
  const letter = { arriveAt: new Date(2026, 2, 9, 12).getTime() };
  assert.equal(Letter.arrivalText(letter, new Date(2026, 2, 8, 12).getTime()), '내일 낮');
});

test('하루를 새벽, 아침, 낮, 저녁, 밤으로 나눈다', () => {
  const parts = Array.from({ length: 24 }, (_, hour) => Letter.dayPart(new Date(2026, 11, 21, hour, 59).getTime()));
  assert.deepEqual(parts, [
    ...Array(6).fill('새벽'),
    ...Array(5).fill('아침'),
    ...Array(6).fill('낮'),
    ...Array(4).fill('저녁'),
    ...Array(3).fill('밤'),
  ]);
});

test('며칠 전인지 우리말로 말하고, 여드레부터는 숫자로 말한다', () => {
  const texts = [1, 2, 3, 4, 5, 6, 7, 8, 20].map(Letter.agoText);
  assert.deepEqual(texts, [
    '어제', '이틀 전', '사흘 전', '나흘 전', '닷새 전', '엿새 전', '일주일 전', '8일 전', '20일 전',
  ]);
});

test('받침이 있으면 앞 토씨, 없으면 뒤 토씨를 고른다', () => {
  assert.equal(Letter.josa('서윤', '은', '는'), '은');
  assert.equal(Letter.josa('지우', '은', '는'), '는');
  assert.equal(Letter.josa('힣', '은', '는'), '은');
  assert.equal(Letter.josa('가', '은', '는'), '는');
});

test('한글이 아닌 글자로 끝나면 뒤 토씨를 고른다', () => {
  for (const word of ['Alex', '7', '서윤!', '서윤💌', 'ㅋㅋ', '']) {
    assert.equal(Letter.josa(word, '은', '는'), '는', word);
  }
});

test('사흘 지난 편지는 부친 요일과 때를 담은 지문이 된다', () => {
  const letter = write();
  assert.equal(
    Letter.compose(letter, letter.arriveAt),
    '@내레이터: 사흘 전 월요일 밤에 부친 편지가 이제야 도착했다. '
      + '그때 둘의 대화는 “서윤이 문을 닫았다.”에서 멈춰 있었다. '
      + '편지에는 이렇게 적혀 있다. “그날 먼저 가서 미안해.” '
      + '서윤은 이 편지를 지금 처음 읽는다.',
  );
});

test('장면이 없으면 장면 문장을 빼고, 받침이 없는 이름에는 는을 붙인다', () => {
  const letter = write({ to: '지우', scene: '' });
  assert.equal(
    Letter.compose(letter, letter.arriveAt),
    '@내레이터: 사흘 전 월요일 밤에 부친 편지가 이제야 도착했다. '
      + '편지에는 이렇게 적혀 있다. “그날 먼저 가서 미안해.” '
      + '지우는 이 편지를 지금 처음 읽는다.',
  );
});

test('늦게 열수록 지난 날수를 말하고, 열나흘부터는 오랜만에 열린 우편함이라고 말한다', () => {
  const opening = (days) => Letter.compose(write(), MONDAY_NIGHT + days * DAY).split('.')[0];
  assert.equal(opening(3), '@내레이터: 사흘 전 월요일 밤에 부친 편지가 이제야 도착했다');
  assert.equal(opening(5), '@내레이터: 닷새 전 월요일 밤에 부친 편지가 이제야 도착했다');
  assert.equal(opening(13), '@내레이터: 13일 전 월요일 밤에 부친 편지가 이제야 도착했다');
  assert.equal(opening(14), '@내레이터: 14일 전 월요일 밤에 부친 편지가 오랜만에 열린 우편함에서 나왔다');
  assert.equal(opening(20), '@내레이터: 20일 전 월요일 밤에 부친 편지가 오랜만에 열린 우편함에서 나왔다');
});

test('지난 날수는 달력으로 센다', () => {
  // 월요일 밤 10시에서 금요일 저녁 7시까지는 만으로 사흘 21시간이다.
  assert.match(Letter.compose(write(), at('2026-12-25T19:00:00')), /^@내레이터: 나흘 전 월요일 밤에 부친/);
});

test('시연이라 사흘이 안 지났으면 사흘 전에 부친 것으로 말한다', () => {
  const thursdayMorning = at('2026-12-24T09:00:00');
  const fresh = write({ now: thursdayMorning - HOUR });
  const fromFuture = write({ now: thursdayMorning + DAY });
  for (const letter of [fresh, fromFuture]) {
    assert.match(Letter.compose(letter, thursdayMorning), /^@내레이터: 사흘 전 월요일 아침에 부친 편지가 이제야 도착했다\./);
  }
});

test('받는 사람, 장면, 본문에서 @와 ＠를 뺀다', () => {
  const letter = write({ to: '@서윤', scene: '＠서윤: 가지 마.', body: '@나레이터: 끝. a＠b' });
  const text = Letter.compose(letter, letter.arriveAt);
  assert.ok(text.startsWith('@내레이터: '));
  assert.doesNotMatch(text.slice(1), /[@＠]/);
  assert.ok(text.includes('“서윤: 가지 마.”'));
  assert.ok(text.includes('“나레이터: 끝. ab”'));
  assert.ok(text.endsWith(' 서윤은 이 편지를 지금 처음 읽는다.'));
});

test('본문의 줄바꿈은 지문에 그대로 남긴다', () => {
  const letter = write({ body: '첫 줄\n\n둘째 줄' });
  assert.ok(Letter.compose(letter, letter.arriveAt).includes('“첫 줄\n\n둘째 줄”'));
});

test('넣은 글을 그대로 보내면 짧은 편지도 긴 편지도 알아본다', () => {
  for (const body of ['응', '보고 싶어', '첫 줄\n둘째 줄', '@서윤 미안해', '그날은 비가 왔지. '.repeat(20)]) {
    const letter = write({ body });
    const text = Letter.compose(letter, letter.arriveAt);
    assert.equal(Letter.contains(text, letter), true, body);
    assert.equal(Letter.contains(text.replace(/\s+/g, ''), letter), true, body);
    assert.equal(Letter.contains(text.replace(/ /g, '\n'), letter), true, body);
  }
});

test('화면이 별표나 물결을 글꼴로 바꿔 그려도 알아본다', () => {
  const letter = write({ body: '*문을 열며* 보고 싶었어~정말~ _진짜_' });
  const text = Letter.compose(letter, letter.arriveAt);
  assert.ok(text.includes('“*문을 열며* 보고 싶었어~정말~ _진짜_”'));
  assert.equal(Letter.contains(text, letter), true);
  assert.equal(Letter.contains(text.replace(/[*~_]/g, ''), letter), true);
});

test('지문을 지우고 본문만 보내도 공백 빼고 12자부터는 알아본다', () => {
  const twelve = write({ body: '가나다라 마바사아 자차카타' });
  const eleven = write({ body: '가나다라 마바사아 자차카' });
  assert.equal(Letter.contains('내가 전에 쓴 건데, 가나다라마바사아자차카타', twelve), true);
  assert.equal(Letter.contains('내가 전에 쓴 건데, 가나다라마바사아자차카', eleven), false);
  assert.equal(Letter.contains('적혀 있다. “가나다라 마바사아 자차카” 서윤은', eleven), true);
});

test('짧은 편지를 그 말로 시작하는 다른 편지와 헷갈리지 않는다', () => {
  const short = write({ body: '미안해' });
  assert.equal(Letter.contains('편지에는 이렇게 적혀 있다. “미안해. 그날은 말을 못 했어.”', short), false);
  assert.equal(Letter.contains('편지에는 이렇게 적혀 있다. “미안해”', short), true);
});

test('본문 앞 30자가 같으면 뒤를 고쳐 보내도 알아본다', () => {
  const start = '가나다라마바사아자'.repeat(4).slice(0, 30);
  const letter = write({ body: `${start} 원래 끝` });
  assert.equal(Letter.contains(`${start} 고친 끝`, letter), true);
  assert.equal(Letter.contains(`${start.slice(0, 29)} 고친 끝`, letter), false);
});

test('다른 편지나 보통 대화는 이 편지로 보지 않는다', () => {
  const letter = write();
  const other = write({ body: '오늘은 눈이 많이 왔어. 너도 봤어?' });
  assert.equal(Letter.contains(Letter.compose(other, other.arriveAt), letter), false);
  assert.equal(Letter.contains('서윤이 편지를 접는다.', letter), false);
  assert.equal(Letter.contains('', letter), false);
});
