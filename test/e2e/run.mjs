// 크롬에 확장을 실제로 올리고, 모의 제타에서 편지 한 통의 처음과 끝을 돌려 본다.
//
//   npx playwright install chromium   처음 한 번
//   npm run test:e2e
//   CHROME_PATH=/usr/bin/chromium   쓸 크롬. 정식 크롬은 --load-extension을 막아 두어 Chromium이나 Chrome for Testing이어야 한다.
//   SHOTS=폴더                       주요 화면을 그림으로 남긴다.

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// import는 NODE_PATH를 보지 않아서, 저장소 밖에 설치된 playwright는 require로 찾는다.
const { chromium } = await import('playwright').catch(() => createRequire(import.meta.url)('playwright'));

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MOCK = fileURLToPath(new URL('./mock/', import.meta.url));
const DAY = 86_400_000;
const PATIENCE = 10_000;
const { CHROME_PATH, SHOTS } = process.env;

const LETTER = {
  to: '서윤',
  body: '그날 우산을 씌워 줘서 고마웠어.\n말은 못 했지만 하루 종일 그 생각만 했어.',
  scene: '내일은 맑대. 늦지 마.',
};

const profile = mkdtempSync(join(tmpdir(), 'zeta-late-letter-'));
process.on('exit', () => rmSync(profile, { recursive: true, force: true, maxRetries: 5 }));
let context;
let worker;
let failed = 0;
process.once('SIGINT', () => context?.close()); // Ctrl+C로 멈춰도 크롬이 다 닫힌 뒤에 프로필을 지운다

try {
  await launch();

  await scenario('대화방에는 우체통이 하나 있고, 방이 아닌 화면에는 없다', async () => {
    // 방이 아닌 화면을 먼저 연다. 나중에 연 방에 우체통이 뜬 뒤에도 없으면 정말 없는 것이다.
    const lobby = await visit('https://zeta-ai.io/ko/explore');
    const page = await enter(newRoom());
    assert.equal(await mailbox(page).count(), 1);
    assert.equal(await page.locator('#zeta-late-letter').count(), 0, '바깥 페이지에도 우체통이 있음');
    assert.equal(await mailbox(lobby).count(), 0, '방이 아닌 화면에 우체통이 있음');
  });

  await scenario('부친 편지는 봉투만 보이고, 사흘 뒤에 도착하며, 배지는 비어 있다', async () => {
    const room = newRoom();
    const page = await enter(room);
    await ll(page, 'open').click();
    await ll(page, 'body').fill(LETTER.body);
    await shot(page, '1-편지지');
    await ll(page, 'post').click();
    await arrive(page, 'waiting');
    assert.ok(!(await everything(page)).includes('고마웠어'), '패널을 닫은 화면에 본문이 남음');

    await ll(page, 'open').click();
    await ll(page, 'sealed').waitFor();
    await shot(page, '2-봉투');
    const text = await everything(page);
    assert.ok(!text.includes('고마웠어') && !text.includes('하루 종일'), '봉투 화면에 본문이 남음');

    const [letter, ...others] = await letters();
    assert.equal(others.length, 0);
    assert.equal(letter.body, LETTER.body);
    assert.equal(letter.to, room.name, '받는 사람은 마지막으로 말한 캐릭터로 채워져 있어야 함');
    assert.equal(letter.roomId, room.id);
    assert.equal(letter.roomUrl, `https://zeta-ai.io/ko/rooms/${room.id}`);
    assert.equal(letter.roomName, room.title);
    assert.ok(Math.abs(Date.now() - letter.sentAt) < 60_000);
    assert.equal(letter.arriveAt - letter.sentAt, 3 * DAY);
    assert.equal(await badge(), '');
    assert.deepEqual(await sent(page), []);
  });

  await scenario('기다리는 편지가 있는 방에는 더 부칠 수 없고, 다른 방에는 부칠 수 있다', async () => {
    const room = newRoom();
    const page = await enter(room);
    const sameRoom = await enter(room);
    await post(page);
    await arrive(sameRoom, 'waiting');
    await ll(sameRoom, 'open').click();
    await ll(sameRoom, 'sealed').waitFor();
    assert.equal(await ll(sameRoom, 'post').filter({ visible: true }).count(), 0, '부치기 단추가 남아 있음');

    const other = await enter(newRoom('도하', '밤 열두 시 편의점'));
    assert.equal(await mailbox(other).getAttribute('data-state'), 'empty');
    await post(other);
    assert.deepEqual((await letters()).map((l) => l.roomName).sort(), [room.title, '밤 열두 시 편의점'].sort());
  });

  await scenario('사흘이 지나면 배지가 1이 되고 봉투가 열린다', async () => {
    const page = await enter(newRoom());
    await post(page);
    assert.equal(await badge(), '');
    // 여기서는 저장된 때를 밀어 시간을 건너뛴다. 진짜 사흘 뒤에는 이 알람이 배지를 바꾼다.
    const [{ arriveAt }] = await letters();
    const alarm = await worker.evaluate(() => chrome.alarms.get('arrival'));
    assert.equal(alarm?.scheduledTime, arriveAt, '도착 시각에 걸린 알람이 없음');

    await passThreeDays();
    await until(async () => (await badge()) === '1', '배지가 1이 됨');
    await arrive(page, 'arrived');
    await shot(page, '3-도착');
    await ll(page, 'open').click();
    await ll(page, 'letter').waitFor();
    assert.ok((await ll(page, 'letter').innerText()).includes('그날 우산을 씌워 줘서 고마웠어.'));
    await shot(page, '4-열린-편지');
  });

  await scenario('입력창에 넣으면 지문이 들어가지만 저절로 보내지지는 않는다', async () => {
    const letter = { ...LETTER, body: LETTER.body + ' 비가 오면 우체국 앞에서 네 생각이 나.'.repeat(18) };
    const page = await enter(newRoom());
    await post(page, letter);
    await passThreeDays();
    const { y: dockTop } = await dock(page).boundingBox();
    const text = await fill(page);
    assert.match(text, /^@내레이터: 사흘 전 [일월화수목금토]요일 (새벽|아침|낮|저녁|밤)에 부친 편지가 이제야 도착했다\. /);
    assert.ok(text.includes(`“${LETTER.scene}”`) && text.includes(`“${letter.body}”`), text);
    assert.ok(text.endsWith('서윤은 이 편지를 지금 처음 읽는다.'), text);
    assert.equal(await chat(page).locator('body').evaluate(() => mock.draft), text, '제타가 채운 글을 알아채지 못함');

    await sleep(1000); // 보내지 않는 것은 기다려 봐야 안다
    const button = await ll(page, 'open').boundingBox();
    const { y: grownTop } = await dock(page).boundingBox();
    assert.ok(grownTop < dockTop - 50, '긴 글을 넣었는데 입력창이 자라지 않음');
    assert.ok(button.y + button.height <= grownTop, '우체통이 자란 입력창에 가려짐');
    assert.deepEqual(await sent(page), []);
    assert.equal(await input(page).inputValue(), text);
    assert.equal((await letters())[0].readAt, null);
    assert.equal(await badge(), '1');
  });

  await scenario('보내면 읽은 편지가 되고, 다 써진 첫 반응이 편지함에 남는다', async () => {
    const page = await enter(newRoom());
    await post(page);
    await passThreeDays();
    const text = await fill(page);
    await recordReplies();
    await send(page);
    await until(async () => (await letters())[0].readAt, '읽은 편지가 됨');
    await until(async () => (await badge()) === '', '배지가 사라짐');
    assert.deepEqual(await sent(page), [text]);

    const finished = await finishedReply(page);
    await until(async () => (await letters())[0].reply, '첫 반응이 저장됨');
    assert.deepEqual(await recordedReplies(), [finished], '쓰는 도중의 글이 저장됨');

    await arrive(page, 'empty');
    await openHistory(page);
    assert.equal(await ll(page, 'item').count(), 1);
    assert.ok(squash(await ll(page, 'reply').innerText()).includes(squash(finished)), '편지함에 첫 반응이 없음');
    await shot(page, '5-편지함');
  });

  await scenario('시연 스위치를 켜면 바로 도착하고, 끄면 다시 기다린다', async () => {
    const page = await enter(newRoom());
    await post(page);
    const before = await letters();
    const popup = await openPopup();
    const toggle = popup.locator('[data-ll="demo"]');
    await popup.locator('[data-ll="waiting"]').first().waitFor();

    await toggle.click();
    await arrive(page, 'arrived');
    await until(async () => (await badge()) === '1', '배지가 1이 됨');
    await popup.locator('[data-ll="arrived"]').first().waitFor();
    await shot(popup, '6-팝업');

    await toggle.click();
    await arrive(page, 'waiting');
    await until(async () => (await badge()) === '', '배지가 사라짐');
    assert.deepEqual(await letters(), before, '시연 뒤에 저장된 편지가 달라짐');
  });

  await scenario('새로고침해도 편지가 그대로 있다', async () => {
    const page = await enter(newRoom());
    await post(page);
    await page.reload();
    await arrive(page, 'waiting');

    await passThreeDays();
    await page.reload();
    await arrive(page, 'arrived');

    await fill(page);
    await send(page);
    await until(async () => (await letters())[0].reply, '첫 반응이 저장됨');
    const read = await letters();
    await page.reload();
    await arrive(page, 'empty');
    await openHistory(page);
    assert.equal(await ll(page, 'item').count(), 1);
    assert.deepEqual(await letters(), read, '새로고침 뒤에 저장된 편지가 달라짐');
  });

  await scenario('지문을 고쳐 보내도 본문이 남아 있으면 읽은 편지가 된다', async () => {
    const page = await enter(newRoom());
    await post(page);
    await passThreeDays();
    await fill(page);
    await input(page).fill(`@내레이터: 문틈으로 봉투 하나가 들어왔다. “${LETTER.body}” 비가 다시 내린다.`);
    await send(page);
    await until(async () => (await letters())[0].readAt, '읽은 편지가 됨');
    await until(async () => (await badge()) === '', '배지가 사라짐');
    const finished = await finishedReply(page);
    await until(async () => (await letters())[0].reply === finished, '첫 반응이 저장됨');
  });

  await scenario('도착한 편지를 버리면 배지가 사라지고 새 편지를 쓸 수 있다', async () => {
    const page = await enter(newRoom());
    await post(page);
    await passThreeDays();
    await arrive(page, 'arrived');
    await until(async () => (await badge()) === '1', '배지가 1이 됨');
    await ll(page, 'open').click();
    await ll(page, 'discard').click();
    assert.equal((await letters()).length, 1, '한 번 눌렀는데 버려짐');
    await ll(page, 'discard').getByText('정말 버리기').click();
    await until(async () => (await letters()).length === 0, '편지가 지워짐');
    await until(async () => (await badge()) === '', '배지가 사라짐');
    await arrive(page, 'empty');
    await page.reload();
    await post(page);
    assert.equal((await letters()).length, 1);
  });

  await scenario('같은 글을 두 번 부쳐도 지난번 편지와 헷갈리지 않는다', async () => {
    const letter = { ...LETTER, body: '안녕' };
    const page = await enter(newRoom());
    await (await openPopup()).locator('[data-ll="demo"]').click();
    await post(page, letter, 'arrived');
    await fill(page);
    await send(page);
    const firstReply = await finishedReply(page, 1);
    await until(async () => (await letters())[0].reply === firstReply, '첫 편지의 반응이 저장됨');
    await arrive(page, 'empty');

    await post(page, letter, 'arrived');
    const [{ id }] = await letters();
    const second = async () => (await letters()).find((l) => l.id === id);
    const staysUnread = async () => {
      for (const end = Date.now() + 1500; Date.now() < end; await sleep(100)) {
        const { readAt, reply } = await second();
        assert.deepEqual({ readAt, reply }, { readAt: null, reply: null }, '보내지 않은 편지가 읽은 편지가 됨');
        assert.equal(await mailbox(page).getAttribute('data-state'), 'arrived');
      }
    };
    await staysUnread();
    await fill(page);
    await input(page).fill(''); // 넣었다가 보내지 않고 지운다
    await staysUnread();

    await fill(page);
    await send(page);
    const secondReply = await finishedReply(page, 2);
    assert.notEqual(secondReply, firstReply);
    await until(async () => (await second()).reply === secondReply, '두 번째 편지의 반응이 저장됨');
    assert.ok((await second()).readAt);
    assert.deepEqual((await letters()).map((l) => l.reply).sort(), [firstReply, secondReply].sort());
  });

  await scenario('입력창에 쓰던 글이 있으면 덮어쓰지 않는다', async () => {
    const page = await enter(newRoom());
    await post(page);
    await passThreeDays();
    await arrive(page, 'arrived');
    await input(page).fill('야, 어제는 내가 미안했어.');
    await ll(page, 'open').click();
    await ll(page, 'fill').click();
    await ll(page, 'notice').getByText('쓰던 글이 있어요').waitFor();
    assert.equal(await input(page).inputValue(), '야, 어제는 내가 미안했어.');
    assert.equal((await letters())[0].filledAt, null);
  });

  await scenario('편지를 쓰다가 방을 옮기면 그 편지는 옮긴 방으로 가지 않는다', async () => {
    const page = await enter(newRoom());
    await ll(page, 'open').click();
    await ll(page, 'body').fill(LETTER.body);
    await page.evaluate((id) => history.pushState(null, '', `/ko/rooms/${id}`), randomUUID());
    await send(page); // 대화가 바뀌면 방을 다시 묻는다
    await ll(page, 'body').waitFor({ state: 'hidden' });
    await ll(page, 'open').click();
    assert.equal(await ll(page, 'body').inputValue(), '');
    assert.deepEqual(await letters(), []);
  });
} catch (error) {
  failed += 1;
  console.error(`실행하지 못함: ${error.message}`);
} finally {
  await context?.close().catch(() => {});
}

console.log(failed ? `\n${failed}개 실패` : '\n모두 통과');
process.exitCode = failed ? 1 : 0;

// 크롬과 저장소

async function launch() {
  if (SHOTS) mkdirSync(SHOTS, { recursive: true });
  context = await chromium.launchPersistentContext(profile, {
    // 확장은 새 헤드리스에서만 올라간다. playwright가 받아 둔 크롬이면 channel로 고른다.
    ...(CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: 'chromium' }),
    headless: true,
    handleSIGINT: false,
    viewport: { width: 1000, height: 760 },
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    reducedMotion: 'reduce', // 열리는 도중의 화면이 찍히지 않게
    args: [
      `--disable-extensions-except=${ROOT}`,
      `--load-extension=${ROOT}`,
      ...(CHROME_PATH || process.getuid?.() === 0 ? ['--no-sandbox'] : []),
    ],
  });
  context.setDefaultTimeout(PATIENCE);
  await context.route(/^https?:/, (route) => route.abort()); // 진짜 제타에는 닿지 않는다
  await context.route('https://zeta-ai.io/**', (route) => route.fulfill({ path: join(MOCK, 'host.html') }));
  await context.route('https://frame.pingpong.ai/**', (route) => route.fulfill({ path: join(MOCK, 'frame.html') }));
  worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
}

async function scenario(name, run) {
  const [blank] = context.pages();
  await worker.evaluate(() => chrome.storage.local.clear());
  try {
    await run();
    console.log(`통과  ${name}`);
  } catch (error) {
    failed += 1;
    console.error(`실패  ${name}\n      ${error.message.replaceAll('\n', '\n      ')}`);
    for (const page of context.pages().slice(1)) await shot(page, `실패-${failed}`).catch(() => {});
  }
  for (const page of context.pages()) if (page !== blank) await page.close();
}

function letters() {
  return worker.evaluate(async () => (await chrome.storage.local.get('letters')).letters ?? []);
}

function badge() {
  return worker.evaluate(() => chrome.action.getBadgeText({}));
}

function passThreeDays() {
  return worker.evaluate(async (ms) => {
    const { letters } = await chrome.storage.local.get('letters');
    const older = letters.map((l) => ({ ...l, sentAt: l.sentAt - ms, arriveAt: l.arriveAt - ms }));
    await chrome.storage.local.set({ letters: older });
  }, 3 * DAY + 60_000);
}

// 저장된 적이 있는 첫 반응을 모두 모은다. 나중에 덮어써도 쓰는 도중의 글이 들킨다.
function recordReplies() {
  return worker.evaluate(() => {
    self.replies = new Set();
    chrome.storage.onChanged.addListener(({ letters }) => {
      for (const { reply } of letters?.newValue ?? []) if (reply !== null) self.replies.add(reply);
    });
  });
}

function recordedReplies() {
  return worker.evaluate(() => [...self.replies]);
}

function openPopup() {
  return visit(new URL('/src/popup/popup.html', worker.url()).href);
}

// 모의 제타

function newRoom(name = '서윤', title = '비 오는 날의 우체국') {
  return { id: randomUUID(), name, title };
}

async function visit(url) {
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

async function enter({ id, name, title }) {
  const page = await visit(`https://zeta-ai.io/ko/rooms/${id}?${new URLSearchParams({ name, title })}`);
  await ll(page, 'open').waitFor();
  return page;
}

function chat(page) {
  return page.frameLocator('iframe');
}

function dock(page) {
  return chat(page).locator('[data-testid="chat-bottom-dock"]');
}

function input(page) {
  return chat(page).locator('textarea[name="message"]');
}

function sent(page) {
  return chat(page).locator('body').evaluate(() => mock.sent);
}

function send(page) {
  return chat(page).locator('[data-testid="chat-send-button"]').click();
}

// 다 써진 뒤 화면에 보이는 답장
async function finishedReply(page, turn = 1) {
  const reply = chat(page).locator(`[data-key="local-reply-${turn}"]`);
  await reply.waitFor();
  await reply.locator('[data-streaming-reply]').waitFor({ state: 'detached' });
  return (await reply.locator('.chat').allInnerTexts()).join('\n');
}

// 화면에 있는 글 전부. 섀도 루트, 입력칸의 값, 속성까지 본다.
function everything(page) {
  return chat(page).locator('html').evaluate((html) => {
    const found = [];
    (function visit(node) {
      if (node.nodeType === Node.TEXT_NODE) found.push(node.data);
      if (typeof node.value === 'string') found.push(node.value);
      for (const { value } of node.attributes ?? []) found.push(value);
      if (node.shadowRoot) visit(node.shadowRoot);
      node.childNodes.forEach(visit);
    })(html);
    return found.join('\n');
  });
}

// 우체통

function mailbox(page) {
  return chat(page).locator('#zeta-late-letter');
}

function ll(page, name) {
  return mailbox(page).locator(`[data-ll="${name}"]`);
}

function arrive(page, state) {
  return chat(page).locator(`#zeta-late-letter[data-state="${state}"]`).waitFor({ state: 'attached' });
}

async function post(page, letter = LETTER, state = 'waiting') {
  await ll(page, 'open').click();
  await ll(page, 'to').fill(letter.to);
  await ll(page, 'body').fill(letter.body);
  await ll(page, 'scene').fill(letter.scene);
  await ll(page, 'post').click();
  await arrive(page, state);
}

async function fill(page) {
  await arrive(page, 'arrived');
  await ll(page, 'open').click();
  await ll(page, 'fill').click();
  await until(async () => (await input(page).inputValue()) !== '', '입력창에 글이 들어감');
  return input(page).inputValue();
}

async function openHistory(page) {
  await ll(page, 'open').click();
  await ll(page, 'tab-box').click();
  await ll(page, 'item').first().waitFor();
}

// 그 밖

async function until(check, what) {
  const end = Date.now() + PATIENCE;
  while (!(await check())) {
    if (Date.now() > end) throw new Error(`기다려도 되지 않음: ${what}`);
    await sleep(50);
  }
}

function squash(text) {
  return text.replace(/\s+/g, '');
}

async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), animations: 'disabled' });
}
