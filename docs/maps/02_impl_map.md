---
version: 0.1.0
updated: 2026-12-23
status: done
---

# 구현체 Map

이 문서만 보고 되묻지 않고 만들 수 있게 적었다. 코드와 어긋나면 이 문서를 먼저 고친다.

## 공통 약속

- 언어: 자바스크립트(ES2022). 빌드 도구, 프레임워크, 외부 라이브러리를 쓰지 않는다([DR-09](decisions.md)).
- 콘텐츠 스크립트는 모듈을 쓸 수 없고 서로 전역을 나눠 쓴다. 파일마다 즉시 실행 함수로 감싸고 전역 하나만 내놓는다: `Letter`, `Zeta`, `Mailbox`.
- 시각은 모두 `Date.now()`의 밀리초. 요일과 때는 유저 컴퓨터의 시간대로 읽는다.
- 유저에게 보이는 글은 해요체, 캐릭터가 읽는 글은 소설 지문(한다체).
- 주석은 코드만 봐서는 알 수 없는 이유만 적는다. 한국어로 쓴다.
- 들여쓰기 2칸, 세미콜론 씀, 작은따옴표.

```
manifest.json
icons/icon16.png icon32.png icon48.png icon128.png
src/letter.js            I-01  편지 규칙 (순수 함수)
src/background.js        I-02  보관소: 저장, 알람, 배지
src/frame/zeta.js        I-03  제타 화면과 닿는 부분
src/frame/mailbox.js     I-04  우체통 화면
src/frame/mailbox.css    I-04
src/frame/main.js        I-05  배달 흐름
src/popup/popup.html .css .js   I-06  팝업
test/letter.test.js      I-01 단위 테스트
test/background.test.js  I-02 단위 테스트
test/e2e/                I-07  모의 제타와 크롬 실행 테스트
```

## 데이터

`chrome.storage.local`에 키 두 개만 둔다.

```js
letters: [{
  id: string,            // crypto.randomUUID()
  roomId: string,        // 제타 대화방 주소의 uuid
  roomUrl: string,       // https://zeta-ai.io/ko/rooms/<uuid>
  roomName: string,      // 대화방 머리글에 보이는 이름, 없으면 ''
  to: string,            // 받는 사람, 1~20자
  body: string,          // 편지 본문, 1~500자
  scene: string,         // 부칠 때의 장면 한 줄, 0~80자
  sentAt: number,
  arriveAt: number,      // sentAt + 3일
  filledAt: number | null, // 유저가 '입력창에 넣기'를 누른 시각
  readAt: number | null, // 유저가 보내서 캐릭터가 읽은 시각
  reply: string | null   // 캐릭터의 첫 반응, 1000자까지
}]
settings: { demo: boolean }   // 시연용 '지금 도착' 스위치
```

---

## I-01 · `src/letter.js` · C-01

전역 `Letter`. 크롬 API와 DOM을 쓰지 않는다. 노드에서도 그대로 불러 테스트한다.

```js
Letter.WAIT_DAYS                       // 3
Letter.DAY                             // 86_400_000
Letter.LIMIT                           // { to: 20, body: 500, scene: 80, reply: 1000 }
Letter.create({ id, roomId, roomUrl, roomName, to, body, scene, now }) // -> letter, 잘못되면 Error를 던진다
Letter.stateOf(letter, now, demo)      // -> 'waiting' | 'arrived' | 'read'
Letter.arrivedCount(letters, now, demo)// -> number
Letter.nextArrival(letters, now)       // -> number | null, 아직 안 온 편지 중 가장 이른 arriveAt
Letter.arrivalText(letter, now)        // -> '오늘 밤' | '내일 밤' | '목요일 밤'
Letter.compose(letter, now)            // -> 제타 입력창에 넣을 글
Letter.contains(text, letter)          // -> boolean, 화면의 글이 이 편지인가
Letter.agoText(days)                   // -> '사흘 전'
Letter.dayPart(ms)                     // -> '새벽' | '아침' | '낮' | '저녁' | '밤'
Letter.josa(word, a, b)                // -> 받침이 있으면 a, 없으면 b
```

로직

1. `create`: `to`, `body`, `scene`의 앞뒤 공백을 없앤다. `to`가 비면 `roomName`, 그것도 비면 `'상대'`. `to`는 20자, `scene`은 80자에서 자르고 줄바꿈은 빈칸으로 바꾼다. `body`가 비면 `Error('편지가 비어 있어요.')`, 500자를 넘으면 `Error('편지는 500자까지 쓸 수 있어요.')`, `roomId`가 없으면 `Error('대화방을 찾지 못했어요.')`. `arriveAt = now + 3 * DAY`, `filledAt`과 `readAt`과 `reply`는 `null`.
2. `stateOf`: `readAt`이 있으면 `'read'`. `demo`거나 `now >= arriveAt`이면 `'arrived'`. 나머지는 `'waiting'`.
3. `dayPart`: 0~5시 새벽, 6~10시 아침, 11~16시 낮, 17~20시 저녁, 21~23시 밤.
4. `agoText`: 0 오늘, 1 어제, 2 이틀 전, 3 사흘 전, 4 나흘 전, 5 닷새 전, 6 엿새 전, 7 일주일 전, 나머지 `N일 전`.
5. `arrivalText`: 도착일이 오늘이면 `오늘 `, 내일이면 `내일 `, 그 밖에는 `목요일 ` 뒤에 `dayPart(arriveAt)`. 날짜는 달력 날짜로 센다(24시간 단위로 세지 않는다).
6. `compose`: 아직 도착할 때가 안 된 편지를 열었으면(시연) 남은 시간만큼 부친 때를 앞당겨 본다. 방금 부친 편지도 사흘 전에 부친 것으로 읽힌다. `days`는 부친 날과 오늘이 달력으로 며칠 차이인지다. 월요일 밤에 부쳐 금요일 저녁에 열면 만으로는 사흘이지만 `나흘 전 월요일 밤`이라고 해야 맞다. 아래 문장을 빈칸 하나로 잇는다.
   - `days < 14`: `@내레이터: 사흘 전 월요일 밤에 부친 편지가 이제야 도착했다.`
   - `days >= 14`: `@내레이터: 20일 전 월요일 밤에 부친 편지가 오랜만에 열린 우편함에서 나왔다.`
   - `scene`이 있으면: `그때 둘의 대화는 “{scene}”에서 멈춰 있었다.`
   - `편지에는 이렇게 적혀 있다. “{body}”`
   - `{to}{은|는} 이 편지를 지금 처음 읽는다.`
   - `to`, `scene`, `body` 안의 `@`와 `＠`는 뺀다. 제타 대화창이 `@이름:`을 말하는 사람 표시로 읽기 때문이다.
7. `contains`: 양쪽에서 공백과 `@`, `＠`, `*`, `_`, `~`, 백틱을 모두 없애고 비교한다. `적혀있다.“본문”`이 통째로 들어 있으면 참. 본문이 공백 빼고 12자 이상이면 본문 앞 30자만 들어 있어도 참(유저가 지문을 고쳐 보냈을 때).
8. `josa`: 마지막 글자가 한글이면 받침으로 가른다. 한글이 아니면 `b`.

에러와 엣지케이스

| 상황 | 결과 |
|---|---|
| 본문이 공백뿐 | `편지가 비어 있어요.` |
| 본문 501자 | `편지는 500자까지 쓸 수 있어요.` |
| 받는 사람과 방 이름이 둘 다 빔 | `상대` |
| `now === arriveAt` | 도착 |
| 컴퓨터 시계가 뒤로 감(now < sentAt) | 기다리는 중으로 둔다 |
| 본문에 줄바꿈 | 글에는 그대로 남기고, `contains`는 무시하고 비교 |

성능 제약 없음.

---

## I-02 · `src/background.js` · C-02

서비스 워커. 첫 줄에서 `importScripts('letter.js')`. 화면은 모두 이 파일에 메시지로만 부탁하고 저장소를 직접 쓰지 않는다. 읽기는 메시지로, 바뀐 것은 `chrome.storage.onChanged`로 안다.

메시지(`chrome.runtime.sendMessage`). 답은 항상 객체이고 실패하면 `{ ok: false, error }`.

| 요청 | 보내는 곳 | 답 |
|---|---|---|
| `{ type: 'room' }` | 대화방 | `{ ok: true, room: { roomId, roomUrl } }`, 방이 아니면 `room: null` |
| `{ type: 'list', roomId? }` | 대화방, 팝업 | `{ ok: true, letters, demo }`, 새 편지가 앞 |
| `{ type: 'post', draft: { to, body, scene, roomName } }` | 대화방 | `{ ok: true, letter }` |
| `{ type: 'filled', id }` | 대화방 | `{ ok: true }`, 이미 넣었으면 그대로 둔다 |
| `{ type: 'read', id }` | 대화방 | `{ ok: true }`, 이미 읽었으면 그대로 둔다 |
| `{ type: 'reply', id, reply }` | 대화방 | `{ ok: true }`, 이미 있으면 그대로 둔다 |
| `{ type: 'discard', id }` | 대화방, 팝업 | `{ ok: true }`, 기다리는 편지는 `{ ok: false, error: '부친 편지는 되찾을 수 없어요.' }` |
| `{ type: 'demo', on }` | 팝업 | `{ ok: true }` |

로직

1. 방 알아내기: `sender.tab.url`을 `/^https:\/\/zeta-ai\.io\/(?:[a-z]{2}\/)?rooms\/([0-9a-f-]{36})/i`로 읽는다. 대화창은 다른 주소의 프레임이라 스스로는 방을 모른다. `roomUrl`은 물음표와 샵 뒤를 뗀 주소.
2. `post`: 방마다 우체통에는 한 통만 넣는다([DR-05](decisions.md)). 같은 방에 `readAt`이 `null`인 편지가 있으면 `{ ok: false, error: '아직 전하지 않은 편지가 있어요.' }`.
3. 저장이 겹쳐 편지가 사라지지 않게 쓰기는 한 줄로 세운다(`let queue = Promise.resolve()`에 이어 붙인다).
4. `refresh()`: 배지 글자는 도착한 편지 수(0이면 `''`), 배지 색 `#E5484D`. 다음 도착 시각에 알람 `arrival` 하나를 건다. 없으면 지운다. 시연 스위치가 켜져 있으면 알람은 필요 없다.
5. `refresh()`는 `onInstalled`, `onStartup`, 알람, 저장소 변경 때 부른다.
6. 알람은 배지만 바꾼다. 알림(푸시)은 띄우지 않는다([DR-04](decisions.md)).

에러 처리: 모르는 `type`은 `{ ok: false, error: '모르는 요청이에요.' }`, 없는 편지의 `id`는 `{ ok: false, error: '편지를 찾지 못했어요.' }`. 저장소 오류는 메시지를 그대로 담아 돌려준다. 어떤 경우에도 답을 보내지 않고 끝내지 않는다.

---

## I-03 · `src/frame/zeta.js` · C-03

전역 `Zeta`. **제타 화면의 구조를 아는 코드는 이 파일에만 둔다.** 제타가 바뀌면 여기만 고친다.

```js
Zeta.input()        // -> HTMLTextAreaElement | null
Zeta.roomName()     // -> string
Zeta.partner()      // -> 마지막으로 말한 캐릭터 이름, 없으면 ''
Zeta.scene()        // -> 마지막 메시지의 마지막 문장, 80자까지. 없으면 ''
Zeta.fill(text)     // -> boolean, 입력창에 넣고 커서를 둔다. 보내지는 않는다
Zeta.trace(letter)  // -> { sent: boolean, reply: string | null }
Zeta.watch(callback)// -> stop(), 대화 목록이나 입력창이 바뀌면 300ms 모아 부른다
Zeta.anchor()       // -> { right, bottom }, 우체통을 놓을 자리(px)
```

기대는 화면 구조. 2026-12-23에 공개된 대화창 화면(scene-2026.12.07.2)에 가짜 대화를 넣어 직접 띄워 보고 적었다.

| 무엇 | 선택자 | 알아 둘 것 |
|---|---|---|
| 입력창 | `textarea[name="message"]` | 5,000자까지. 리액트 비제어 입력 |
| 아래쪽 묶음 | `[data-testid="chat-bottom-dock"]` | 입력창을 감싼다. 긴 글을 넣으면 위로 자란다 |
| 보내기 | `[data-testid="chat-send-button"]` | 빈 입력에도 켜져 있다(이어쓰기). 확장은 누르지 않는다 |
| 방 이름 | `[data-testid="chat-header-profile"]` | 플롯 이름이다. 캐릭터 이름이 아니다 |
| 메시지 한 줄 | `[role="log"] [data-key]` | 마지막 줄에는 `#message-<id>`가 없어 `data-key`로 찾는다 |
| 글 | `.chat` | 지문은 `span`, 대사는 `div` |
| 내 말풍선, 상대 말풍선 | `.self-end`, `.self-start` | 지문은 둘 다 아니다 |
| 말한 사람 | `span.caption1` | 말풍선 바깥 상자에 있다 |
| 지금 보이는 답장 | `.swiper-slide-active` | 다시 쓰기로 답장이 여러 개일 때 |
| 쓰는 중인 답장 | `[data-streaming-reply]` | `message-loading`은 다 쓴 뒤에도 남아 있어 쓰지 않는다 |

보내면 일어나는 일: 입력창이 비고, `pending-user-message`(내 글)와 `local-reply-1`(답장)이 이 순서로 함께 붙는다. 답장이 다 써지면 내 글은 `message-<id>`가 되고 답장 줄은 키가 그대로인 채 `[data-streaming-reply]`만 사라진다.

로직

1. `partner`: 상대 말풍선 가운데 마지막 것의 이름. 지문만 있으면 `''`.
2. `scene`: 마지막 메시지의 마지막 문장. 대화가 멈춘 곳이다.
3. `fill`: 리액트가 값을 알아채도록 `HTMLTextAreaElement.prototype`의 `value` 설정자로 넣고 `input` 이벤트를 보낸다. 넣은 뒤 `input().value === text`면 `true`.
4. `trace(letter, after)`: 입력창에 편지가 아직 있으면 보내지 않은 것이다. `after`는 입력창에 넣을 때 마지막이던 줄의 키(`lastKey()`)다. 그 줄이 화면에 있으면 그 아래만 본다. 메시지 줄을 아래에서부터 읽어 `Letter.contains`가 참인 줄을 찾는다. 바로 다음 줄에 상대의 글이 나오기 시작했으면 `sent: true`. 전송이 실패하면 다음 줄이 없으니 편지는 도착한 채로 남는다. 다음 줄이 다 써졌으면 그 글이 `reply`, 쓰는 중이면 `null`.
5. `watch`: `document.body`에 `MutationObserver` 하나. 변화가 생기면 300ms 뒤에 한 번 부른다. 답장이 이어서 써지는 동안에도 300ms마다 부르고, 마지막 변화 뒤에도 꼭 한 번 부른다. 입력창에 글을 쓸 때도 부른다(입력창이 자라면 우체통도 비켜야 한다).
6. `anchor`: 오른쪽 8px, 아래쪽 묶음의 윗변에서 56px 위. 제타의 '맨 아래로' 단추(윗변에서 12~44px)와 마지막 답장의 고치기 단추(4~36px)를 비킨다. 묶음이 없으면 아래에서 120px. 대화가 짧아 그 자리에 마지막 줄의 고치기, 다시 쓰기 단추가 오면 그 단추들 위 8px로 올린다.

엣지케이스: 입력창이 아직 없으면 `fill`은 `false`. 목록이 가상 스크롤이라 오래된 줄은 화면에 없을 수 있다. 그때 `trace`는 `sent: false`이고 저장된 값은 바꾸지 않는다.

---

## I-04 · `src/frame/mailbox.js`, `mailbox.css` · C-04

전역 `Mailbox`. 받은 값을 그리기만 하고 저장소나 제타를 모른다.

```js
const box = Mailbox.create({ css, onPost, onFill, onDiscard });
box.render({ letters, now, demo, draft: { to, scene }, anchor: { right, bottom } });
box.notify(text);   // 잠깐 뜨는 한 줄 안내
box.close();        // 편지지를 닫는다
box.remove();       // 화면에서 없앤다
```

- `css`: 스타일 글. `new CSSStyleSheet()`로 넣는다.
- `onPost({ to, body, scene })`, `onFill(letter)`, `onDiscard(letter)`: `Promise<{ ok, error? }>`를 돌려준다. 실패하면 `error`를 화면에 보여 준다. `onPost`와 `onFill`이 성공하면 패널을 닫는다.
- `letters`는 이 방의 편지 전부. `Letter.stateOf`로 상태를 나눈다.

화면

1. 뿌리는 `document.body`에 붙인 `<div id="zeta-late-letter" data-state="empty|waiting|arrived">`이고 열린 섀도 루트를 쓴다. 제타의 스타일과 섞이지 않는다.
2. 떠 있는 단추(44px, `anchor` 자리). 제타의 머리글(z-index 30)보다 위, 메뉴(40)와 대화 상자(50)보다 아래에 둔다. `empty`는 우체통, `waiting`은 봉한 봉투와 `목요일 밤 도착` 꼬리표, `arrived`는 열린 봉투와 빨간 `1`과 `편지가 도착했어요` 꼬리표.
3. 단추를 누르면 패널(폭 320px, 화면이 좁으면 화면 폭에 맞춤)이 단추 위에 열린다. 탭은 `편지`와 `편지함` 둘.
4. `편지` 탭은 상태에 따라 셋 중 하나.
   - `empty` 편지지: 받는 사람, 본문(글자 수 `0/500`), 지금 장면 한 줄, `부치기`. 안내 `사흘 뒤에 도착해요. 지금 장면도 함께 전해요. 부치면 고칠 수 없어요.`
   - `waiting` 봉투: `목요일 밤에 도착해요.` `그때까지 {to}{은|는} 편지가 오는 줄 몰라요.` 내용은 보여 주지 않는다([DR-06](decisions.md)).
   - `arrived` 열린 편지: 부친 날, 본문, `입력창에 넣기`(주 단추), `버리기`(한 번 더 묻는다: `정말 버리기`). 안내 `입력창에 넣은 뒤 보내기는 직접 눌러 주세요.` 시연 스위치로 일찍 연 편지면 `시연 중이라 사흘 전에 부친 편지로 넣어요. 보내기는 직접 눌러 주세요.`
5. `편지함` 탭: 읽은 편지를 새것부터. 부친 날과 읽은 날, 본문, 첫 반응. 첫 반응이 없으면 `첫 반응을 아직 받아 적지 못했어요.` 비어 있으면 `아직 전한 편지가 없어요.`
6. 받는 사람과 지금 장면은 `draft`를 따라 바뀌다가 유저가 고치면 멈춘다. 받는 사람은 본문을 쓰기 시작해도 멈춘다. 쓰던 글은 패널을 닫았다 열어도 남는다. `render`가 다시 불려도 입력 중인 칸은 건드리지 않는다.
7. 패널 안에서 누른 글쇠가 제타로 새지 않게 막는다(`keydown`, `keyup`, `keypress`의 전파를 멈춘다). `Esc`는 패널을 닫는다.
8. 키보드로 모두 쓸 수 있고, 단추에는 읽히는 이름(`aria-label`)이 있다. 움직임은 `prefers-reduced-motion`이면 끈다.

테스트용 이름표(`data-ll`): `open`, `badge`, `panel`, `close`, `tab-letter`, `tab-box`, `to`, `body`, `count`, `scene`, `post`, `sealed`, `letter`, `fill`, `discard`, `history`, `item`, `reply`, `notice`.

---

## I-05 · `src/frame/main.js` · C-05

대화창 프레임에서 마지막으로 실행된다. `Zeta`, `Mailbox`, 배경을 잇는다.

1. `refresh()`: 입력창이 없거나(아직 여는 중, 다른 화면) 배경에 `room`을 물어 방이 아니면 우체통을 없앤다. 방이면 `list`를 받아 `Mailbox.render`. 시작할 때, 대화가 바뀔 때(`Zeta.watch`), `chrome.storage.onChanged`, 화면이 다시 보일 때, 30초마다 부른다. 방이 바뀌었으면 우체통을 새로 만든다. 쓰던 편지가 다른 방으로 부쳐지면 안 된다. 답을 기다리는 사이에 방이 바뀌었으면 그 답은 버린다. 제타가 방을 옮겨도 주소를 그때그때 다시 묻기 때문에 따라간다.
2. `onPost`: `Zeta.roomName()`을 붙여 `post`.
3. `onFill`: 입력창에 유저가 쓰던 글이나 고쳐 놓은 지문이 있으면 덮지 않고 `입력창에 쓰던 글이 있어요. 보내거나 지운 뒤 다시 눌러 주세요.`라고 답한다. 비어 있으면 `Zeta.fill(Letter.compose(letter, now))`. 실패하면 `입력창을 찾지 못했어요.` 성공하면 `filled`를 보내고 `입력창에 넣었어요. 읽어 보고 보내기를 눌러 주세요.`
4. `deliver()`: 입력창에 넣은 적이 있고(`filledAt`) 첫 반응이 없는 편지마다 `Zeta.trace`. 넣은 적이 없는 편지는 찾지 않는다. 같은 글을 두 번 부치면 지난번 편지를 이번 편지로 잘못 알아보기 때문이다. `sent`인데 아직 읽음이 아니면 `read`를 보내고 다음 차례를 기다린다. 읽은 편지에 `reply`가 있으면 `reply`를 보내고 `첫 반응을 편지함에 남겼어요.`라고 알린다.
5. 확장이 새로 고쳐져 연결이 끊기면(`chrome.runtime.id`가 없음) 관찰과 타이머를 멈추고 우체통을 없앤다.

---

## I-06 · `src/popup/` · C-06

폭 320px. `letter.js`를 먼저 불러 상태를 센다.

1. 도착한 편지: 방 이름, `편지 도착`, 누르면 그 방을 새 탭으로 연다(`chrome.tabs.create`). 옆에 `버리기`(한 번 더 묻는다).
2. 가는 중인 편지: 방 이름, `목요일 밤 도착`. 누르면 방을 연다.
3. 전한 편지 수: `전한 편지 3통은 각 대화방의 편지함에 있어요.`
4. 편지가 하나도 없으면 `제타 대화방 오른쪽 아래 우체통에서 첫 편지를 써 보세요.`
5. 맨 아래 스위치 `시연용: 지금 도착`. 켜면 가는 중인 편지가 사흘 지난 것으로 바뀐다. 설명 `켜 두면 사흘을 건너뛰어요. 끄면 원래 날짜로 돌아가요.`
6. 작은 글씨 `편지는 이 브라우저에만 저장돼요.`

이름표(`data-ll`): `arrived`, `waiting`, `read-count`, `empty`, `open-room`, `discard`, `demo`.

---

## I-07 · `test/e2e/` · C-07

크롬에 확장을 실제로 올리고, 제타 주소에는 모의 화면을 끼워 넣어 처음부터 끝까지 돌린다. 모의 화면은 I-03 표의 구조만 흉내 낸 직접 만든 페이지다. 제타의 파일은 저장소에 넣지 않는다.

- `mock/host.html`: 바깥 페이지. `https://frame.pingpong.ai/v1/index.html`을 프레임으로 연다.
- `mock/frame.html`: 머리글, 대화 목록, 입력창, 보내기. 보내면 내 글(`pending-user-message`)과 쓰는 중인 답장이 함께 붙고, 다 써지면 I-03에 적은 대로 바뀐다.
- `run.mjs`: `playwright`로 실행. `CHROME_PATH`가 있으면 그 크롬을 쓴다.

---

## changelog

- 0.1.0 (2026-12-23) 처음 씀
- 0.1.1 (2026-12-23) 공개된 대화창 화면에 지어낸 대화를 넣어 띄워 보고 I-03의 선택자와 보낸 뒤 순서를 고침. 전역 충돌을 막으려고 파일을 즉시 실행 함수로 감쌈. I-05는 방을 매번 다시 묻는 것으로 바꿈
- 0.1.2 (2026-12-23) 전체를 이어 붙인 뒤 코드를 다시 읽고 고침. `filledAt`을 더해 같은 글을 두 번 부쳐도 헷갈리지 않게 하고, 답장이 나오기 시작해야 전한 것으로 침. 지난 날수를 달력으로 셈. 우체통을 제타의 메뉴와 대화 상자 아래에 둠
- 0.1.3 (2026-12-23) 검수에서 나온 것을 고침. 방이 바뀌면 우체통을 새로 만들고, 유저가 쓰던 글을 덮어쓰지 않고, 넣은 자리 아래만 찾고, 버리기를 한 번 더 묻고, 짧은 대화에서 고치기 단추를 비킴. 도착과 첫 반응을 글로도 알림
