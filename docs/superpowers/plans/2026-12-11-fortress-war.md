# 요새전 웹 버전 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 카톡 봇 "요새전 쟁탈전"을 15명이 각자 폰으로 하는 웹 게임으로 만든다. 진행자 화면이 턴을 자동으로 돌리고, 팀마다 볼 수 있는 정보만 받는다.

**Architecture:** 규칙 엔진은 순수 JS 모듈(`js/engine/`)로, 상태와 예약을 넣으면 새 상태와 이벤트를 돌려준다. 진행자 페이지(`host.html`)가 이 엔진을 돌리고, 결과를 Firebase Realtime DB의 팀별 비밀 경로에 쓴다. 플레이어 페이지(`index.html`)는 자기 팀 경로만 읽고, 자기 예약 경로에만 쓴다. 숨김은 화면이 아니라 데이터 단계에서 보장한다.

**Tech Stack:** 정적 HTML + ES modules (빌드 없음), Firebase compat SDK 10.x (Realtime Database + Anonymous Auth, `vendor/`에 넣어 둠), Node 22 `node --test`, firebase-tools 에뮬레이터, Playwright (사전 설치된 것 사용).

**Spec:** `docs/superpowers/specs/2026-12-11-fortress-war-design.md`

## Global Constraints

- 팀은 3개로 고정이다. id와 화면 이름: `duck`=오리, `hamster`=햄스터, `squid`=오징어. 팀 색: 오리 노랑, 햄스터 주황, 오징어 파랑.
- 장소 id와 이름: `F_duck`=오리요새, `F_hamster`=햄스터요새, `F_squid`=오징어요새, `mine`=광산, `tA`=땅굴A(오리↔오징어), `tB`=땅굴B(오리↔햄스터), `tC`=땅굴C(오징어↔햄스터).
- 직업 수치는 다음과 같다(hp/atk/spd).
  - 경비원 `guard` 7/1/1
  - 광부 `miner` 5/2/2
  - 도적 `thief` 4/3/3
  - 봄버맨 `bomber` 3/2/3
  - 의무병 `medic` 3/1/4
  - 전략가 `strategist` 3/0.5/5
- 팀 구성 제한:
  - 팀당 3~7명이다.
  - 경비원은 정확히 1명이어야 한다.
  - 광부와 도적은 각각 1~2명이다.
  - 지원 직업(봄버맨, 의무병, 전략가)은 합쳐서 최대 2명이고, 각 지원 직업은 1명까지다.
- 기본 설정값:
  - `turnSec:120`, `turns:15`, `mineMin:1`, `mineMax:3`, `bombDamage:3`
  - `vaultA:50`, `vaultB:50`, `jobPickSec:120`, `resultSec:20`, `warnSec:30`
- 고정 수치:
  - 쿨타임 3이다. N턴에 쓰면 N+4턴부터 다시 쓸 수 있다.
  - 폭탄은 N턴에 설치하면 N+2턴 끝에 터진다.
  - 자폭 반격 피해는 3이다.
  - 상성: 경비원이 도적을 공격하면 2, 도적이 경비원을 공격하면 1.5이다.
  - 방어막은 피해를 1 줄인다.
  - 직업변경은 최대 3회다.
- 화면 문구는 모두 한국어로 하고, 존댓말 "~요"체를 쓴다.
- 플레이어 브라우저가 받는 어떤 데이터에도 다른 팀의 위치, 체력, 예약, 지갑, 폭탄 정보가 없어야 한다. 단, 우리 팀원이 있는 장소의 적은 이름과 직업만 보인다.
- 빌드 과정은 없다. GitHub Pages에 저장소 루트를 그대로 올린다.
- 코드 주석과 커밋 메시지에 모델 이름을 넣지 않는다.

## Review Focus

1. **게임 도중 진행자 화면을 새로고침하거나 PC가 잠들었다 깨어나는 경우**: DB에 저장된 단계와 마감 시각으로 이어 가야 한다. 이미 지난 마감은 한 번만 처리해야 하며, 턴이 두 번 계산되면 안 된다. (Task 10의 `test_resume_after_reload_does_not_double_resolve`)
2. **턴 도중 직업을 바꿔서 예약해 둔 능력을 더 이상 쓸 수 없게 된 경우**: 결과 계산 때 다시 검사해서 "행동 실패"를 내고 대기로 처리해야 한다. 오류로 멈추면 안 된다. (Task 5의 `stale action after job change becomes failed wait`)
3. **같은 턴에 서로를 공격하거나, 먼저 죽은 사람의 행동이 남아 있는 경우**: 죽은 사람의 남은 행동은 처리하지 않는다. 죽은 사람은 다시 공격받지 않고, 코인도 두 번 옮겨지지 않는다. (Task 5의 `dead mid-turn actor does not act`)
4. **개인 링크를 다른 폰에서 다시 열거나, 링크가 잘못됐거나, 게임이 이미 끝난 경우**: 같은 사람으로 다시 들어오게 한다. 키가 틀리면 "링크를 다시 확인해 주세요"를 보여준다. (Task 11의 `invalid key shows message`)
5. **팀 인원이 3명뿐인데 두 명이 지원 직업을 먼저 고르려는 경우**: 그러면 필수 직업을 채울 자리가 없어지므로 그 카드를 막아야 한다. 시간이 끝나 자동 배정할 때도 제한을 어기면 안 된다. (Task 2의 `availableJobs blocks support when required slots would be lost`)

---

## File Structure

```
fortress-war/
  index.html            플레이어 페이지 (?g=게임ID&k=개인키)
  host.html             진행자 페이지 (?g=게임ID&h=진행자키, 파라미터 없으면 새 게임 만들기)
  css/style.css
  js/config.js          Firebase 설정값 (진행자가 채움) + 에뮬레이터 사용 여부
  js/engine/constants.js  팀/장소/직업/설정 기본값, 표시 이름
  js/engine/rng.js        시드 RNG
  js/engine/map.js        이동 가능 여부
  js/engine/jobs.js       팀 구성 제한, 고를 수 있는 직업, 자동 배정
  js/engine/state.js      게임 상태 생성
  js/engine/actions.js    행동 검증, 가능한 행동 목록
  js/engine/turn.js       턴 계산
  js/engine/views.js      팀/개인/공개/진행자 시야, 이벤트 필터
  js/engine/format.js     이벤트 → 한국어 문장
  js/engine/awards.js     개인 기록 수상
  js/engine/bots.js       가짜 플레이어 행동
  js/net/db.js            DB 어댑터 (firebase / memory) + 경로
  js/host/controller.js   진행자 단계 진행, 타이머, 요청 처리, 시야 게시
  js/ui/dom.js            작은 DOM 도우미
  js/ui/player.js         플레이어 화면 (광장/직업/게임/결과/최종)
  js/ui/host.js           진행자 화면
  js/ui/mapview.js        지도 SVG
  js/ui/rules.js          규칙 보기 내용
  vendor/firebase-*-compat.js
  database.rules.json
  firebase.json           에뮬레이터 설정
  package.json            "type":"module", 테스트 스크립트
  tests/engine/*.test.js
  tests/rules/rules.test.js
  tests/host/controller.test.js
  tests/e2e/smoke.mjs
  README.md               Firebase 준비와 배포 방법 (한국어)
```

## 공통 데이터 형태 (모든 Task가 따름)

```js
// Player
{ id, name, team:'duck'|'hamster'|'squid', job:null|JobId, hp, loc:LocId, wallet:0,
  dead:false, diedTurn:null, cd:{ [abilityKey]: readyTurn }, shield:0, stealth:false,
  jobChangesLeft:3, bot:false }
// GameState
{ turn:1, settings, players:{[id]:Player}, vaults:{duck:{A,B},hamster:{A,B},squid:{A,B}},
  bombs:[{id, loc, team, owner, explodeTurn}], stats:{[id]:{stolen,mined,kills,blocks,deposited}},
  nextBombId:1 }
// Action
{type:'wait'} | {type:'move',to} | {type:'attack',target} | {type:'mine'} |
{type:'raid',team,vault:'A'|'B'} | {type:'guard',vault:'A'|'B'} | {type:'bomb'} |
{type:'selfdestruct'} | {type:'heal',target} | {type:'shield',target} |
{type:'bind',target} | {type:'stealth',target}
// abilityKey: 'bomb' | 'heal' | 'shield' | 'bind' | 'stealth'  (쿨타임 있는 것만)
// Event
{ kind, turn, actor?, target?, loc?, team?, vault?, amount?, reason?,
  witnesses:[team...],   // 일어난 순간 그 장소에 살아 있던 팀 (actor/target 팀 포함)
  stealthActor?:true,    // actor가 은신 중 → 다른 팀에게는 "누군가"
  public?:true }         // 전체 공지 (vaultRobbed, scores)
```

Event kind 목록:
- 이동, 전투: `move`, `wait`, `attack`, `attackMiss`, `death`, `suicideHit`
- 코인: `mine`, `raid`, `raidBlocked`, `raidFail`, `coinTransfer`, `coinLost`, `deposit`
- 폭탄: `bombPlaced`, `bombExplode`, `bombHit`
- 지원 능력: `heal`, `healFail`, `shieldOn`, `shieldAbsorb`, `bind`, `bound`, `stealth`
- 상태: `respawn`, `actionFailed`, `jobChanged`
- 전체 공지: `vaultRobbed`(public)

---

### Task 1: 프로젝트 뼈대, 상수, RNG, 지도

**Files:**
- Create: `package.json`, `.gitignore`, `js/engine/constants.js`, `js/engine/rng.js`, `js/engine/map.js`
- Test: `tests/engine/map.test.js`

**Interfaces:**
- Produces:
  - `TEAMS = ['duck','hamster','squid']`, `TEAM_NAME`, `LOCS`, `LOC_NAME`, `FORTRESS = {duck:'F_duck',...}`
  - `JOBS = {guard:{hp:7,atk:1,spd:1,name:'경비원'},...}`, `SUPPORT_JOBS = ['bomber','medic','strategist']`, `REQUIRED_JOBS = ['guard','miner','thief']`, `JOB_MAX = {guard:1,miner:2,thief:2,bomber:1,medic:1,strategist:1}`
  - `DEFAULT_SETTINGS`, `COOLDOWN = 3`, `BOMB_FUSE = 2`, `SELF_DESTRUCT_DMG = 3`, `MAX_JOB_CHANGES = 3`
  - `makeRng(seed:number) → () => number` (mulberry32)
  - `rngInt(rng, min, max) → int` (양 끝 포함), `shuffle(rng, arr) → arr`
  - `neighbors(loc) → LocId[]`, `canMove(from, to) → boolean`

- [ ] **Step 1:** 이 폴더에서 `git init`을 한다. `package.json`에 `{"type":"module","scripts":{"test":"node --test tests/engine tests/host"}}`를 넣고, `.gitignore`에 `node_modules/`를 넣는다.
- [ ] **Step 2: 실패하는 테스트 작성** `tests/engine/map.test.js`

```js
test('fortress connects to mine and its two tunnels', () => {
  assert.deepEqual(new Set(neighbors('F_duck')), new Set(['mine','tA','tB']));
  assert.deepEqual(new Set(neighbors('F_squid')), new Set(['mine','tA','tC']));
  assert.deepEqual(new Set(neighbors('F_hamster')), new Set(['mine','tB','tC']));
});
test('tunnel only reaches its two fortresses', () => {
  assert.equal(canMove('tA','F_hamster'), false);
  assert.equal(canMove('tA','F_squid'), true);
  assert.equal(canMove('tA','tB'), false);
  assert.equal(canMove('mine','tA'), false);
  assert.equal(canMove('F_duck','F_squid'), false);
  assert.equal(canMove('mine','mine'), false);
});
test('rng is deterministic per seed', () => {
  const a = makeRng(7), b = makeRng(7);
  assert.equal(a(), b());
  const r = makeRng(1);
  for (let i = 0; i < 200; i++) {
    const v = rngInt(r, 1, 3);
    assert.ok(v >= 1 && v <= 3);
  }
});
```

- [ ] **Step 3:** `npm test`를 실행한다. 모듈이 없어서 FAIL이 나와야 한다.
- [ ] **Step 4:** constants, rng, map을 구현한다. 연결 정보는 무방향 간선 9개로 둔다: `F_*–mine`(3개), `F_duck–tA`, `F_squid–tA`, `F_duck–tB`, `F_hamster–tB`, `F_squid–tC`, `F_hamster–tC`.
- [ ] **Step 5:** `npm test`를 실행해 PASS를 확인한다.
- [ ] **Step 6:** 커밋한다: `git add -A && git commit -m "feat: engine constants, rng and map"`

---

### Task 2: 팀 구성 제한, 직업 고르기, 자동 배정

**Files:**
- Create: `js/engine/jobs.js`
- Test: `tests/engine/jobs.test.js`

**Interfaces:**
- Consumes: Task 1의 상수, `shuffle`
- Produces:
  - `teamJobCounts(players:Player[]) → {[job]:n}`
  - `compositionError(players:Player[]) → string|null`: 팀 하나를 받아 완성된 구성을 검사한다. 인원 3~7, 필수 직업 각각 최소 1명, `JOB_MAX`, 지원 직업 합계 ≤2를 본다.
  - `availableJobs(team:Player[], playerId) → JobId[]`: 그 사람이 지금 고를 수 있는 직업 목록이다. 나머지 미정 인원으로 아직 빠진 필수 직업을 채울 수 있을 때만 허용한다.
  - `autoAssign(team:Player[], rng) → {[playerId]:JobId}`: `job===null`인 사람에게만 배정한다. 빠진 필수 직업을 먼저 채우고, 나머지는 `availableJobs` 안에서 무작위로 고른다.
  - `canChangeJobTo(team:Player[], playerId, newJob) → boolean`: 그 사람의 직업을 바꾼다고 가정했을 때 `compositionError`가 null인지 본다.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
const mk = (id, job=null) => ({ id, team:'duck', job });
test('only one guard per team', () => {
  const t = [mk('a','guard'), mk('b'), mk('c'), mk('d')];
  assert.ok(!availableJobs(t,'b').includes('guard'));
});
test('availableJobs blocks support when required slots would be lost', () => {
  const t = [mk('a','medic'), mk('b'), mk('c')];  // 3명, 필수 3개 남음, 미정 2명
  assert.deepEqual(new Set(availableJobs(t,'b')), new Set(['guard','miner','thief']));
});
test('same support job at most once, support total at most 2', () => {
  const t = [mk('a','medic'), mk('b','bomber'), mk('c'), mk('d'), mk('e'), mk('f')];
  const av = availableJobs(t,'c');
  assert.ok(!av.includes('strategist') && !av.includes('medic'));
});
test('autoAssign fills required first and yields valid composition', () => {
  for (let s = 1; s <= 50; s++) for (const n of [3,4,5,6,7]) {
    const t = Array.from({length:n}, (_,i) => mk('p'+i));
    const a = autoAssign(t, makeRng(s));
    const done = t.map(p => ({...p, job:a[p.id]}));
    assert.equal(compositionError(done), null);
  }
});
test('compositionError rejects 2 players and 8 players', () => {
  assert.match(compositionError([mk('a','guard'), mk('b','miner')]), /3/);
});
test('sole guard cannot change away', () => {
  const t = [mk('a','guard'), mk('b','miner'), mk('c','thief')];
  assert.equal(canChangeJobTo(t,'a','miner'), false);
  assert.equal(canChangeJobTo(t,'b','thief'), false); // 광부가 0명이 됨
});
```

- [ ] **Step 2:** `npm test`를 실행한다. FAIL이 나와야 한다.
- [ ] **Step 3:** `jobs.js`를 구현한다.
- [ ] **Step 4:** `npm test`를 실행해 PASS를 확인한다.
- [ ] **Step 5:** 커밋한다: `git commit -am "feat: team job composition rules"` (새 파일은 `git add`를 먼저 한다)

---

### Task 3: 게임 상태 만들기

**Files:**
- Create: `js/engine/state.js`
- Test: `tests/engine/state.test.js`

**Interfaces:**
- Consumes: Task 1, 2
- Produces:
  - `createGame(roster:[{id,name,team,bot?}], settings?:Partial) → GameState`: 직업은 null이고, 위치는 자기 요새다. 금고는 설정값으로 채운다. `turn:1`이다.
  - `rosterError(roster) → string|null`: 팀마다 인원이 3~7명인지, 이름이 비어 있거나 중복되지 않는지 본다.
  - `setJob(state, id, job) → void`: hp를 새 직업의 최대치로 바꾼다. 남은 직업변경 횟수는 바꾸지 않는다.
  - `teamPlayers(state, team) → Player[]`
  - `clone(state) → GameState` (`structuredClone`)
  - `teamScore(state, team) → number` = 금고 A + 금고 B

- [ ] **Step 1: 실패하는 테스트 작성**

```js
test('createGame places everyone at own fortress with default vaults', () => {
  const s = createGame(roster15());
  assert.equal(s.players.p0.loc, 'F_duck');
  assert.deepEqual(s.vaults.squid, {A:50, B:50});
  assert.equal(s.players.p0.jobChangesLeft, 3);
});
test('settings override vaults and are stored', () => {
  const s = createGame(roster15(), {vaultA:10, bombDamage:5});
  assert.equal(s.vaults.duck.A, 10);
  assert.equal(s.settings.bombDamage, 5);
  assert.equal(s.settings.turns, 15);
});
test('rosterError: team of 2, duplicate names', () => { /* 각각 non-null */ });
test('setJob sets hp to max', () => {
  const s = createGame(roster15());
  setJob(s, 'p0', 'guard');
  assert.equal(s.players.p0.hp, 7);
});
```

(`roster15()` 도우미는 `tests/engine/helpers.js`에 만든다. 팀당 5명이고 id는 `p0`~`p14`, 0~4는 duck, 5~9는 hamster, 10~14는 squid다. 이 파일에 `withJobs(state, {p0:'guard',...})`와 `place(state, id, loc)`도 같이 둔다.)

- [ ] **Step 2:** FAIL을 확인한다. **Step 3:** 구현한다. **Step 4:** PASS를 확인한다. **Step 5:** 커밋한다: `feat: game state creation`

---

### Task 4: 행동 검증과 가능한 행동 목록

**Files:**
- Create: `js/engine/actions.js`
- Test: `tests/engine/actions.test.js`

**Interfaces:**
- Consumes: Task 1~3
- Produces:
  - `canAct(state, id) → boolean`: 살아 있으면 true다. 죽었으면(쉬는 턴 포함) false다.
  - `visibleEnemyIds(state, team) → id[]`: 우리 팀원(살아 있는)이 있는 장소에 있고, 살아 있고, `stealth`가 false인 적이다.
  - `validateAction(state, id, action) → {ok:true} | {ok:false, reason:string}`: 이유는 한국어로 쓴다. **예약 시점**에 쓴다. 공격, 속박, 회복, 방어막 대상은 같은 장소에 있어야 하고, 공격과 속박 대상은 `visibleEnemyIds`에 있어야 한다.
  - `legalActions(state, id) → Action[]`: 지금 고를 수 있는 모든 행동이다(`wait` 포함). UI 버튼과 봇이 같이 쓴다.
  - `canChangeJobNow(state, id, newJob) → {ok, reason}`: `jobChangesLeft>0`이어야 하고, (살아서 자기 요새에 있거나 `diedTurn===state.turn-1`)이어야 하고, `canChangeJobTo`도 통과해야 한다.
- 규칙: 직업별 행동은 다음과 같다. 모든 직업은 `wait`, `move`, `attack`을 할 수 있다.
  - 경비원: `guard`
  - 광부: `mine` (광산에서만)
  - 도적: `raid` (`team`의 요새에 있어야 하고, 자기 팀은 안 됨)
  - 봄버맨: `bomb`, `selfdestruct`
  - 의무병: `heal`, `shield` (같은 장소의 살아 있는 아군, 자신 포함)
  - 전략가: `bind` (같은 장소의 보이는 적, 전략가는 안 됨), `stealth` (같은 장소의 아군, 자신 포함)
  - 쿨타임: `cd[key] > state.turn`이면 쓸 수 없다.
  - 공격: 아군은 대상이 될 수 없다.

- [ ] **Step 1: 실패하는 테스트 작성** (각 테스트는 대표 사례 하나씩)

```js
test('move must follow map', ...)          // tA→F_hamster 는 reason 포함 ok:false
test('raid requires standing in that enemy fortress', ...)
test('cannot attack or bind stealthed enemy', ...)
test('bind cannot target strategist', ...)
test('heal target must be same location ally', ...)
test('cooldown blocks until readyTurn', () => {
  s.players.p3.cd.bomb = 5; s.turn = 4;
  assert.equal(validateAction(s,'p3',{type:'bomb'}).ok, false);
  s.turn = 5;
  assert.equal(validateAction(s,'p3',{type:'bomb'}).ok, true);
});
test('dead player cannot act; resting player may change job', () => {
  s.players.p0.dead = true; s.players.p0.diedTurn = 3; s.turn = 4;
  assert.equal(canAct(s,'p0'), false);
  assert.equal(canChangeJobNow(s,'p0','thief').ok, true /* 구성 허용 시 */);
});
test('legalActions only contains actions that validate', () => {
  for (const a of legalActions(s,'p1')) assert.ok(validateAction(s,'p1',a).ok);
});
```

- [ ] **Step 2:** FAIL을 확인한다. **Step 3:** 구현한다. **Step 4:** PASS를 확인한다. **Step 5:** 커밋한다: `feat: action validation`

---

### Task 5: 턴 계산 ① 속박·은신, 약탈, 속도순 행동

**Files:**
- Create: `js/engine/turn.js`
- Test: `tests/engine/turn.core.test.js`

**Interfaces:**
- Consumes: Task 1~4
- Produces:
  - `resolveTurn(state, actions:{[id]:Action}, rng) → {state:GameState, events:Event[]}`: 순수 함수다(입력을 바꾸지 않는다). 돌려주는 상태의 `turn`은 +1이다.
  - 내부 함수 `damage(st, ctx, targetId, amount, killerId|null, events)`: 방어막이 있으면 피해를 1 줄이고 방어막을 없앤다. hp ≤ 0이면 사망 처리한다. 이 Task와 Task 6이 같이 쓴다.
- 처리 순서 (spec 5.4). 이 Task에서는 0~3을 만든다.
  0. 모든 플레이어의 `stealth=false`로 둔다. 각 예약을 `validateAction`으로 **다시 검사한다.** 실패하면 `actionFailed` 이벤트를 내고 `wait`로 바꾼다. 예약이 없거나 행동할 수 없는 사람은 `wait`다(이벤트 없음).
  1. 전략가의 `bind`와 `stealth`를 속도순(같으면 rng)으로 적용한다. bind 대상은 `bound` 집합에 들어간다. 쿨타임은 `cd[key]=turn+4`다.
  2. 약탈을 처리한다. 처리하지 않는 경우: bound거나 죽었거나 위치가 안 맞는 도적은 `actionFailed`. 경비원이 그 금고를 지키는 조건: 그 팀 경비원이 살아 있고, 자기 요새에 있고, bound가 아니고, `guard` 행동의 vault가 같아야 한다. 지키면 도적마다 `raidBlocked`를 내고 피해 1(killer null)을 주며, 경비원 stats.blocks를 도적 수만큼 올린다. 안 지키면 spec 5.5 표대로 나눈다. 성공하면 `raid`와 지갑 증가, stats.stolen 증가, 그리고 금고 팀 기준으로 공개 이벤트 `vaultRobbed{team,vault,amount:총액}`를 낸다. 실패(0)면 `raidFail`과 피해 1이다.
  3. 나머지 행동을 속도 내림차순(같으면 rng)으로 처리한다. 처리 시점에 행동자가 죽었거나 bound면 건너뛴다(bound는 `bound` 이벤트).
     - `move`: 위치를 바꾼다.
     - `attack`: 그 순간 같은 장소에 대상이 살아 있어야 한다. 아니면 `attackMiss`. 피해는 atk(상성 적용)이고 killer는 공격자다.
     - `mine`: `rngInt(mineMin,mineMax)`만큼 얻는다. stats.mined 증가.
     - `heal`: hp가 가득이면 `healFail`. 아니면 +1(최대치까지).
     - `shield`: `shield=1`.
     - `bomb`: `{loc, team, owner, explodeTurn: turn+2}`를 추가하고 `bombPlaced`.
     - `selfdestruct`, `guard`, `wait`: 이벤트만(`wait`) 내거나 아무것도 안 한다.
- 사망 처리(`damage` 안에서):
  - `dead=true`, `diedTurn=turn`, `death` 이벤트(actor=killer, target=victim)를 낸다.
  - killer가 있으면 지갑을 옮기고 `coinTransfer`, 없으면 `coinLost`(지갑이 0보다 클 때만)를 낸다. killer의 stats.kills도 올린다.
  - victim이 이번 턴에 `selfdestruct`를 예약했고 killer가 있으면, killer에게 `SELF_DESTRUCT_DMG` 피해를 준다(killer null). `suicideHit` 이벤트를 낸다.
- 모든 이벤트의 `witnesses`에는 그 순간 그 장소에 살아 있는 팀과, actor·target의 팀을 넣는다. actor가 `stealth`면 `stealthActor:true`를 붙인다.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
test('bind stops thief raid in same turn', () => {
  // 오리 전략가 p4, 햄스터 도적 p6, 둘 다 F_duck. p6 raid duck A, p4 bind p6
  const {state, events} = resolveTurn(s, {p4:{type:'bind',target:'p6'}, p6:{type:'raid',team:'duck',vault:'A'}}, makeRng(1));
  assert.equal(state.vaults.duck.A, 50);
  assert.equal(state.players.p6.wallet, 0);
});
test('guarded vault: raiders lose 1 hp, guard gets block stat', ...);
test('guard outside own fortress does not protect', ...);
test('raid split: 2 thieves on 50 → 5 each; vault 7 with 2 thieves → 3 each; vault 1 with 2 → both fail -1hp', ...);
test('vaultRobbed public event carries total and no actor', () => {
  const ev = events.find(e => e.kind === 'vaultRobbed');
  assert.equal(ev.public, true); assert.equal(ev.actor, undefined); assert.equal(ev.amount, 10);
});
test('faster target escapes slower attacker', ...); // 의무병(4)이 이동, 광부(2)가 공격 → attackMiss
test('guard vs thief damage is 2, thief vs guard is 1.5', ...);
test('shield absorbs 1 then disappears', ...);
test('selfdestruct triggers even when attacker is slower', () => {
  // 봄버맨 p13(hp 3→1로 세팅) selfdestruct, 경비원 p0 공격 → 봄버맨 사망, p0 hp 7-3=4
});
test('kill transfers wallet to killer; raid-fail death loses wallet', ...);
test('dead mid-turn actor does not act', ...); // 빠른 도적이 느린 광부를 죽이면 광부의 mine 미처리
test('stale action after job change becomes failed wait', () => {
  // p1 예약 mine 후 setJob(p1,'thief') → actionFailed, 위치·지갑 그대로
});
test('stealthed actor flagged', ...); // 전략가가 아군에게 stealth → 그 아군 move 이벤트 stealthActor:true
test('resolveTurn does not mutate input', ...);
```

- [ ] **Step 2:** FAIL을 확인한다. **Step 3:** 구현한다. **Step 4:** PASS를 확인한다. **Step 5:** 커밋한다: `feat: turn resolution core`

---

### Task 6: 턴 계산 ② 폭탄, 부활, 입금, 게임 끝

**Files:**
- Modify: `js/engine/turn.js` (0~3단계 뒤에 4~6단계를 붙인다)
- Create: `js/engine/awards.js`
- Test: `tests/engine/turn.end.test.js`, `tests/engine/awards.test.js`

**Interfaces:**
- Consumes: Task 5의 `resolveTurn` 내부 구조, `damage`
- Produces:
  - `resolveTurn` 4~6단계
  - `isGameOver(state) → boolean`: `state.turn > settings.turns`이면 true다(마지막 턴을 계산한 뒤).
  - `winners(state) → team[]`: 점수가 가장 높은 팀들이다(동점이면 여러 팀).
  - `awards(state) → [{key:'stolen'|'mined'|'kills'|'blocks'|'deposited', label, value, ids:[...]}]`
    - label: `💰 약탈왕`, `⛏️ 채굴왕`, `⚔️ 킬왕`, `🛡️ 수비왕`, `🏦 배달왕`
    - 최댓값이 0이면 그 상은 `ids:[]`다.
- 단계:
  4. `explodeTurn===turn`인 폭탄마다 `bombExplode`(loc, witnesses는 그 장소에 있는 팀)를 낸다. 그 장소의 살아 있는 **적**(bomb.team이 아닌 팀)에게 `settings.bombDamage` 피해(killer null)를 주고 `bombHit`를 낸 뒤 폭탄을 없앤다.
  5. `diedTurn === turn-1`인 사람(이번 턴에 쉰 사람)을 부활시킨다. 자기 요새, hp 최대, 방어막 0으로 두고 `respawn`을 낸다. 이번 턴에 죽은 사람은 다음 턴에 쉰다.
  6. 살아서 자기 요새에 있고 지갑이 0보다 크면, 잔고가 적은 금고(같으면 A)에 넣고 `deposit`을 낸다. stats.deposited를 올린다.
  - 마지막으로 `turn += 1`.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
test('bomb placed turn 3 explodes at end of turn 5, enemies only, damage from settings', () => {
  // 3턴 설치 → 3·4턴 결과에 bombExplode 없음, 5턴에 있음. 같은 장소 아군 hp 그대로, 적 hp -3
});
test('bomb visible owner team only is handled by views (skip here)');
test('died turn N rests N+1, respawns end of N+1, can act N+2', () => {
  // N턴에 사망 → N+1에서 canAct false → N+1 resolve 후 loc=자기요새, hp=max, canAct true
});
test('deposit goes to lower vault, tie to A', ...);
test('player dying in own fortress to bomb does not deposit', ...);
test('isGameOver after resolving turn 15 with turns=15', ...);
test('winners returns all tied teams', ...);
test('awards picks max and ties; zero means no winner', ...);
```

- [ ] **Step 2:** FAIL을 확인한다. **Step 3:** 구현한다. **Step 4:** PASS를 확인한다. **Step 5:** 커밋한다: `feat: bombs, respawn, deposit, end of game`

---

### Task 7: 시야와 이벤트 문장

**Files:**
- Create: `js/engine/views.js`, `js/engine/format.js`
- Test: `tests/engine/views.test.js`, `tests/engine/format.test.js`

**Interfaces:**
- Consumes: Task 1~6
- Produces:
  - `teamView(state, team) → {turn, team, members:[{id,name,job,hp,maxHp,loc,wallet,dead,diedTurn,cd,shield,stealth,jobChangesLeft}], enemies:[{id,name,team,job,loc}], bombs:[{loc,explodeTurn}], scores:{duck,hamster,squid}}`
    - enemies에는 `visibleEnemyIds(state, team)`만 넣는다.
    - bombs에는 우리 팀 폭탄만 넣는다.
  - `teamEvents(events, team) → Event[]`
    - 포함하는 이벤트: `public`이거나, `witnesses`에 team이 있거나, actor·target이 우리 팀인 것
    - 다른 팀에게 보이는 이벤트 중 `stealthActor`인 것은 actor를 `null`로 바꾼다.
    - `vaultRobbed`는 actor 없이 그대로 둔다.
    - `death`는 우리 팀이 witnesses에 없으면 빼서, 킬 소식이 전체에 공개되지 않게 한다.
    - 우리 팀 폭탄의 `bombPlaced`만 남긴다.
  - `personalEvents(events, id) → Event[]`: actor나 target이 그 사람인 것이다. 은신 처리는 teamEvents와 같다.
  - `publicView(state) → {turn, scores}`
  - `formatEvent(e, names:{[id]:name}) → string`: 한국어 문장이다. actor가 null이면 "누군가"로 쓴다. 예:
    - `⚔️ 빠곰 → 반달 공격 (−3)`
    - `💀 반달이(가) 쓰러졌어요`
    - `🚨 오리 금고 A가 털렸어요 (−10)`
    - `🏦 반달 입금 +12 (금고 B)`
    - `💥 광산에서 폭탄이 터졌어요`
  - `formatPersonal(e, myId, names) → string`: 내 시점 문장이다. 예: `⚔️ 빠곰에게 공격당했어요 (−3)`, `🔒 속박당했어요`, `💰 입금 +12`.

- [ ] **Step 1: 실패하는 테스트 작성**

```js
test('teamView never contains enemy hp, wallet, cd, or action', () => {
  const v = teamView(s, 'duck');
  for (const e of v.enemies) assert.deepEqual(Object.keys(e).sort(), ['id','job','loc','name','team']);
});
test('enemy at location with no teammate is not visible', ...);
test('stealthed enemy hidden; stealthed teammate still in members', ...);
test('enemy bombs never appear in teamView', ...);
test('teamEvents hides stealth actor as null for other teams only', ...);
test('kill in a place we are not at is not shown to us', ...);
test('vaultRobbed visible to all teams without actor', ...);
test('formatEvent uses 누군가 for null actor', ...);
test('JSON of teamView for duck contains no hamster/squid member hp (fuzz 200 random games)', () => {
  // bots.js가 없으므로 legalActions 중 무작위 선택으로 10턴 진행. 매 턴 JSON.stringify(teamView)에서
  // 보이는 적이 아닌 다른 팀 id가 없는지, 적 객체에 hp 키가 없는지 확인
});
```

- [ ] **Step 2:** FAIL을 확인한다. **Step 3:** 구현한다. **Step 4:** PASS를 확인한다. **Step 5:** 커밋한다: `feat: per-team views and event text`

---

### Task 8: 가짜 플레이어와 전체 게임 시뮬레이션

**Files:**
- Create: `js/engine/bots.js`
- Test: `tests/engine/sim.test.js`

**Interfaces:**
- Consumes: `legalActions`, `resolveTurn`, `autoAssign`
- Produces: `botAction(state, id, rng) → Action`. 가중치는 이렇게 둔다.
  - 같은 장소에 보이는 적이 있으면 공격 50%
  - 광부가 광산에 있으면 채굴
  - 도적이 적 요새에 있으면 약탈
  - 경비원은 70% 확률로 자기 요새에서 금고방어(A/B 무작위)
  - 나머지는 legalActions 중 무작위

- [ ] **Step 1: 실패하는 테스트 작성**

```js
test('300 random full games run to the end without throwing and keep invariants', () => {
  for (let seed = 1; seed <= 300; seed++) {
    // roster: 팀 크기를 seed에 따라 3~7 섞기. autoAssign → 15턴 botAction으로 진행
    // 매 턴: 모든 hp ≤ maxHp, 금고 ≥ 0, 지갑 ≥ 0, 죽은 사람 diedTurn 존재,
    //        (금고 합 + 지갑 합) 증가량 == 그 턴 채굴 합 (약탈/입금/이전/소실로 새로 생기지 않음)
  }
});
```

- [ ] **Step 2:** FAIL을 확인한다. **Step 3:** 구현한다. **Step 4:** PASS를 확인한다(불변식이 깨지면 Task 5·6을 고친다). **Step 5:** 커밋한다: `feat: bots and full-game simulation`

---

### Task 9: DB 어댑터, 경로, 보안 규칙

**Files:**
- Create: `js/net/db.js`, `js/config.js`, `database.rules.json`, `firebase.json`, `vendor/`(firebase compat 3개)
- Test: `tests/rules/rules.test.js`

**Interfaces:**
- Produces:
  - `paths(gid)` 객체: 아래 경로를 만드는 함수 모음
  - DB 어댑터 인터페이스 (memory와 firebase가 같은 모양)

```js
{ uid:string, now():number /* 서버 기준 ms */, get(path), set(path,val), update(rootPath, patch),
  remove(path), push(path,val), on(path, cb) → unsubscribe }
```

  - `makeMemoryDb(clock) → Adapter`: 테스트용이고 규칙 검사는 하지 않는다.
  - `makeFirebaseDb(config, {emulator}) → Promise<Adapter>`: 익명 로그인 후 `uid`를 채운다. `.info/serverTimeOffset`로 `now()`를 계산한다.
  - `randomKey(len=12) → string` (`crypto.getRandomValues`, 영숫자)

- DB 구조 (`/games/{gid}/…`). `/games`와 `/games/{gid}` 자체는 읽기 금지다.

| 경로 | 내용 | 읽기 | 쓰기 |
|---|---|---|---|
| `meta` | `{created, test}` | 누구나 | 게임이 없을 때 1회 |
| `hostKeys/{hk}` | `true` | 금지 | meta와 함께 생성할 때만 |
| `hosts/{uid}` | hk | 본인 | `auth.uid==$uid` 이고 `hostKeys/{newData}` 존재 |
| `playerKeys/{pk}` | `{name,team,tk}` | 진행자 | 진행자 |
| `who/{uid}` | pk | 본인, 진행자 | `auth.uid==$uid` 이고 `playerKeys/{newData}` 존재 |
| `host` | 전체 상태·설정·로그 | 진행자 | 진행자 |
| `pub` | `{phase, turn, deadline, paused, remainingMs, settings, scores, notices, lobby, final}` | 누구나 | 진행자 |
| `pv/{pk}` | `{name, team, tk, bot}` | 누구나(경로가 비밀) | 진행자 |
| `tv/{tk}` | teamView + 이번 턴 teamEvents + 직업 고르기 현황 | 누구나(경로가 비밀) | 진행자 |
| `me/{pk}` | 이번 턴 personalEvents | 누구나(경로가 비밀) | 진행자 |
| `act/{pk}` | Action | 진행자 | `who/{auth.uid}==$pk` 이고 `pub/phase=='turn'` |
| `req/{pk}/{id}` | `{type:'job', job}` | 진행자 | `who/{auth.uid}==$pk`, 진행자는 삭제 가능 |
| `presence/{pk}` | ts | 진행자 | `who/{auth.uid}==$pk` |
| `chat/all/{id}` | `{uid,name,text,ts}` | 누구나 | 플레이어(`name`이 `playerKeys/{who[uid]}/name`과 같아야 함) 또는 진행자(`name=='진행자'`). text 1~200자 |
| `chat/team/{tk}/{id}` | 같은 형태 | 누구나(경로가 비밀) | `playerKeys/{who[uid]}/tk == $tk` 인 플레이어 또는 진행자 |

  - 진행자 판별식: `root.child('games/'+$gid+'/hosts/'+auth.uid).exists()`

- [ ] **Step 1:** firebase compat 파일을 준비한다. `npm i -D firebase@10 firebase-tools` 후 `node_modules/firebase/`에서 `firebase-app-compat.js`, `firebase-auth-compat.js`, `firebase-database-compat.js`를 `vendor/`로 복사한다. 루트에 없으면 `find node_modules/firebase -name '*-compat.js'`로 찾는다. `firebase.json`에는 database(9000)와 auth(9099) 에뮬레이터와 rules 경로를 넣는다. `npm i -D @firebase/rules-unit-testing`도 설치한다.
- [ ] **Step 2: 실패하는 규칙 테스트 작성** `tests/rules/rules.test.js`

```js
test('player cannot read host state, playerKeys, other act, or games root')
test('player can read own pv and own team tv, cannot list tv/')
test('player can write own act only during turn phase')
test('player cannot write act for another pk')
test('chat/all name spoofing rejected; host may post as 진행자')
test('team chat write rejected for other team tk')
test('who/{uid} rejected for unknown pk')
test('second meta write on existing game rejected')
```

- [ ] **Step 3:** `npx firebase emulators:exec --only database,auth "node --test tests/rules"`를 실행한다. 규칙이 비어 있으므로 FAIL이 나와야 한다. 에뮬레이터 jar를 내려받지 못하면, 그 사실을 보고하고 규칙 테스트를 진행자가 배포 후 확인할 항목으로 README에 남긴 뒤 다음 단계로 넘어간다.
- [ ] **Step 4:** `database.rules.json`과 `db.js`를 구현한다.
- [ ] **Step 5:** 같은 명령으로 PASS를 확인한다. `package.json`에 `"test:rules"` 스크립트를 추가한다.
- [ ] **Step 6:** 커밋한다: `feat: db adapter and security rules`

---

### Task 10: 진행자 컨트롤러 (단계 진행, 타이머, 요청, 게시)

**Files:**
- Create: `js/host/controller.js`
- Test: `tests/host/controller.test.js` (memory 어댑터와 가짜 시계 사용)

**Interfaces:**
- Consumes: 엔진 전체, `paths`, 어댑터
- Produces: `class HostController`
  - `static async createGame(db, {test:boolean}) → {gid, hk}`: meta, hostKeys, hosts를 쓴다.
  - `constructor(db, gid, rng)`, `async load()`: `host`에서 상태를 읽어 이어 간다.
  - `async setRoster(list:[{name,team}]) → [{name,team,pk,link}]`: lobby 단계에서만 된다. `rosterError`를 검사한다. 이미 있는 이름의 pk는 유지한다.
  - `async setSettings(partial)`: lobby 단계에서만 된다.
  - `async startJobs()`: lobby → jobs로 넘긴다. `deadline = now + jobPickSec*1000`
  - `async tick()`: `setInterval(500)`으로 호출한다. 마감이 지났으면 다음으로 넘긴다.
    - jobs → `autoAssign` → turn 1 (deadline = now + turnSec)
    - turn → `act/*`를 읽고 테스트 게임의 bot 미예약자는 `botAction` → `resolveTurn` → `act/*` 삭제 → result (deadline = now + resultSec)
    - result → `isGameOver`면 ended(final: winners·awards·점수), 아니면 turn
    - 처리 전에 `host/lastResolvedTurn`을 확인해서 같은 턴은 두 번 계산하지 않는다.
  - `async pause()` / `async resume()`: `remainingMs`를 저장하거나 복구한다.
  - `async handleRequests()`: `req/*`를 구독한다. jobs 단계면 `availableJobs`, turn이나 result 단계면 `canChangeJobNow`로 검사한다. 통과하면 setJob을 하고(turn이나 result면 `jobChangesLeft-1`과 `jobChanged` 이벤트), 결과를 `me/{pk}.notice`에 쓴 뒤 요청을 삭제하고 publish한다.
  - `async publish()`: `pub`, 모든 `tv/{tk}`, `pv`, `me/{pk}`, 그리고 `host`(전체 상태, 전체 이벤트 로그, 각 플레이어의 현재 예약)를 한 번의 `update`로 쓴다.
  - `lobby` 목록은 `presence`와 `playerKeys`로 만든다(이름, 팀, 접속 여부).

- [ ] **Step 1: 실패하는 테스트 작성**

```js
test('full flow lobby→jobs→turn1→result→turn2 with fake clock')
test('unpicked players auto-assigned when job timer ends')
test('reservation read at deadline; missing = wait; act cleared after')
test('pause freezes deadline; resume restores remaining time')
test('test_resume_after_reload_does_not_double_resolve', async () => {
  // 마감 지난 상태에서 controller A tick → 새 controller B load 후 tick → turn 한 번만 증가
});
test('job change request during turn consumes one of 3 and applies immediately')
test('job change request rejected when not in own fortress; notice written')
test('after last turn phase becomes ended with winners and awards')
test('tv/{tk} for duck never contains other teams private fields after publish')
```

- [ ] **Step 2:** FAIL을 확인한다. **Step 3:** 구현한다. **Step 4:** PASS를 확인한다. **Step 5:** 커밋한다: `feat: host controller`

---

### Task 11: 플레이어 화면

**Files:**
- Create: `index.html`, `css/style.css`, `js/ui/dom.js`, `js/ui/player.js`, `js/ui/mapview.js`, `js/ui/rules.js`

**Interfaces:**
- Consumes:
  - `makeFirebaseDb`, `paths`
  - `legalActions`, `canChangeJobNow`, `availableJobs`: 플레이어가 받은 `tv`로 상태 일부를 다시 만들어 검사한다. 적 정보가 없으므로 상대가 필요한 행동은 `tv.enemies`만 대상으로 쓴다.
  - `formatEvent`, `formatPersonal`
- Produces:
  - `renderMap(svgEl, {members, enemies, bombs, myId, selectable:LocId[]}, onPick)`: 진행자 화면도 이 함수를 같이 쓴다. 진행자는 모든 플레이어를 members로 넘긴다.
  - `RULES_HTML`: 규칙 보기 내용 문자열(직업표, 능력, 지도, 승리 조건, 입금, 부활).
  - `ABILITY_HELP`: 능력 하나당 한 줄 설명 `{guard:'…', raid:'…', …}`

**화면** (세로 폰 기준, 단계는 `pub.phase`를 따른다)
- 공통:
  - 맨 위에 `턴 3/15 · 1:24`(서버 기준 남은 시간)를 둔다. 30초가 남으면 빨간색으로 바꾸고 진동(`navigator.vibrate(200)`)한다.
  - `📖 규칙` 버튼을 둔다.
  - 키가 잘못됐거나 `pv/{pk}`가 없으면 "링크를 다시 확인해 주세요"를 보여준다.
- **lobby**:
  - 팀별 접속자를 점으로 보여준다(●○).
  - 전체 채팅이 있다.
  - "진행자가 게임을 시작하면 바로 넘어가요"를 보여준다.
- **jobs**:
  - 직업 카드 6장을 보여준다. 고를 수 없는 카드는 흐리게 한다.
  - 팀원의 선택을 실시간으로 보여준다(`tv.picks`).
  - 남은 시간을 보여준다.
- **turn**:
  - 지도(SVG)를 둔다. 장소 7개에 우리 팀과 보이는 적을 표시하고, 폭탄은 💣로 표시한다.
  - 내 상태를 보여준다: 체력, 지갑, 쿨타임, `직업변경 n/3 남음`.
  - 행동 버튼은 `legalActions`로 만든다.
    - 대상이 필요한 행동은 버튼을 누른 뒤 대상을 고르게 한다.
    - 이동은 지도에서 반짝이는 장소를 누른다.
  - 버튼을 길게 누르면(500ms) `ABILITY_HELP`를 보여준다.
  - 현재 예약을 `📌 예약: 광산으로 이동`처럼 보여준다. 다른 버튼을 누르면 예약이 바뀐다.
  - 탭: `결과 로그 / 팀 채팅 / 전체 채팅`
  - 쉬는 턴이면 "💤 이번 턴은 쉬어요. 다음 턴에 요새에서 부활해요"와 직업변경 버튼만 보여준다.
- **result**:
  - 20초 동안 오버레이를 띄운다.
  - 맨 위에 "나에게 일어난 일"(`me/{pk}`, `formatPersonal`)을 둔다.
  - 그 아래에 우리 팀 로그와 전체 공지, 팀별 금고 합계를 둔다.
- **ended**: 순위, 우승 팀(공동 포함), 개인 기록 5개를 보여준다.

- [ ] **Step 1:** 화면을 구현한다. 개인 링크로 열면 `who/{uid}=pk`를 쓰고, 30초마다 `presence/{pk}=now`를 쓴다.
- [ ] **Step 2:** 진행자 화면이 아직 없으므로, Node 스크립트로 에뮬레이터에 lobby 상태의 테스트 게임을 만든다(`HostController` + `makeFirebaseDb`). 그 개인 링크를 Playwright로 열어 단계별 스크린샷을 확인한다(deviceScaleFactor 1, 390×844). "invalid key shows message"도 확인한다.
- [ ] **Step 3:** 커밋한다: `feat: player screens`

---

### Task 12: 진행자 화면과 테스트 게임

**Files:**
- Create: `host.html`, `js/ui/host.js`

**Interfaces:**
- Consumes: `HostController`, `renderMap`, `formatEvent`, `RULES_HTML`

**화면** (PC 가로 화면을 기본으로 하고, 폰에서도 깨지지 않게)
- 파라미터가 없으면 `[새 게임 만들기]`와 `[테스트 게임 만들기]` 버튼을 보여준다. 만들면 `?g=…&h=…`로 이동하고, "이 주소를 즐겨찾기 해 두세요" 안내를 띄운다.
- **lobby**:
  - 명단 편집 표(이름, 팀 선택, 추가·삭제)를 둔다. 저장하면 이름별 `[링크 복사]` 버튼이 생긴다.
  - 설정값 입력란(7.5의 5개 + 직업 고르기, 결과 시간)을 둔다.
  - 접속 현황을 보여준다.
  - `[게임 시작]`은 `rosterError`가 있으면 막고, 이유를 보여준다.
- **진행 중**:
  - 전체 지도(모든 플레이어와 모든 폭탄)를 보여준다.
  - 플레이어 표(팀, 직업, 체력, 위치, 지갑, 예약)를 보여준다.
  - 전체 로그를 실명으로 보여준다.
  - 채팅 탭: 전체 채팅과 팀 채팅 3개. 진행자는 전체 채팅에 쓸 수 있다.
  - `[일시정지]`/`[재개]` 버튼을 둔다.
  - Wake Lock을 요청한다. 실패해도 그냥 진행한다.
  - "이 화면을 닫으면 게임이 멈춰요" 안내를 둔다.
- **테스트 게임**:
  - 15명의 봇(`bot:true`, 팀당 5명, 이름 `오리1`~`오징어5`)으로 만든다.
  - 기본 턴 시간은 20초, 결과 시간은 5초, 직업 고르기는 15초다.
  - 봇마다 `[링크 열기]`를 둔다. 새 탭으로 열어 직접 조종할 수 있고, 직접 예약하면 봇 대신 그 예약이 쓰인다.
- **ended**: 최종 결과와 `[새 게임 만들기]`를 보여준다.

- [ ] **Step 1:** 구현한다.
- [ ] **Step 2:** 에뮬레이터와 Playwright로 확인한다. 테스트 게임을 만들고 끝까지 진행한다(턴 5초, 결과 2초로 설정). 봇 링크 두 개(오리1, 햄스터1)를 열어 오리 탭에 햄스터 정보가 보이지 않는지 본다.
- [ ] **Step 3:** 커밋한다: `feat: host screen and test game`

---

### Task 13: README, 종단 확인, 배포 준비

**Files:**
- Create: `README.md`, `tests/e2e/smoke.mjs`
- Modify: `package.json` (`"test:e2e"`)

**Interfaces:**
- Consumes: 모든 이전 Task

- [ ] **Step 1:** `tests/e2e/smoke.mjs`를 작성한다. 에뮬레이터와 `python3 -m http.server`를 띄우고, Playwright로 테스트 게임 1판(턴 3초)을 끝까지 돌린다. 확인할 것:
  - `pub.phase==='ended'`가 된다.
  - 오리 봇 페이지의 모든 네트워크 응답 본문에 보이지 않아야 할 햄스터·오징어 플레이어의 `hp` 필드가 없다.
  - 콘솔 오류가 0개다.
- [ ] **Step 2:** `npm run test:e2e`를 실행해 PASS를 확인한다.
- [ ] **Step 3:** README(한국어)를 쓴다.
  1. Firebase 프로젝트 만들기
  2. Realtime Database 만들기
  3. Authentication에서 "익명" 켜기
  4. `database.rules.json` 내용을 규칙 탭에 붙여넣기
  5. 웹 앱 설정값을 `js/config.js`에 붙여넣기
  6. GitHub Pages 켜기
  7. 테스트 게임으로 확인하기
  8. 행사 당일 순서
- [ ] **Step 4:** 전체 테스트를 실행한다: `npm test && npm run test:rules && npm run test:e2e`
- [ ] **Step 5:** 커밋한다: `docs: setup guide and e2e smoke`
- [ ] **Step 6:** 진행자가 GitHub에 `fortress-war` 저장소를 만들면 이 세션에 연결하고, 새 브랜치로 push한다.
