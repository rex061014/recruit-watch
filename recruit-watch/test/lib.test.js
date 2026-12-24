import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectEvents, extractText, hashText, jsonPage, searchableSource } from '../src/lib.js';

function page(html) {
  const text = extractText(html);
  return { source: searchableSource(html), text, hash: hashText(text), checkedAt: '2027-01-01T00:00:00Z' };
}

const mashup = { id: 'm', name: 'Mash-Up', url: 'x', appearKeywords: ['17th'], disappearKeywords: [], watchTextChanges: true, minTextLength: 0 };
const sopt = { id: 's', name: 'SOPT', url: 'x', appearKeywords: [], disappearKeywords: ['아직 모집기간이 아니에요'], watchTextChanges: false };

test('스크립트와 스타일은 빼고 글자만 뽑는다', () => {
  const text = extractText('<style>.a{}</style><h1>16th</h1><script>var x=1</script><p>Rookie&nbsp;Recruiting</p>');
  assert.equal(text, '16th\nRookie Recruiting');
});

test('첫 확인에서는 공고가 없으면 알리지 않는다', () => {
  const { events, isFirstRun } = detectEvents(mashup, undefined, page('<h1>16th</h1>'));
  assert.equal(isFirstRun, true);
  assert.equal(events.length, 0);
});

test('새 기수 키워드가 나타나면 한 번만 알린다', () => {
  const first = detectEvents(mashup, undefined, page('<h1>16th</h1>'));
  const second = detectEvents(mashup, first.nextState, page('<h1>17th Rookie Recruiting</h1>'));
  assert.ok(second.events.some((e) => e.type === 'keyword'));
  const third = detectEvents(mashup, second.nextState, page('<h1>17th Rookie Recruiting</h1>'));
  assert.equal(third.events.length, 0);
});

test('Next.js 데이터 안의 유니코드 이스케이프 키워드도 찾는다', () => {
  const html = '<script id="__NEXT_DATA__">{"t":"\\ubaa8\\uc9d1 15\\uae30"}</script>';
  const cotato = { id: 'c', name: '코테이토', url: 'x', appearKeywords: ['15기'], disappearKeywords: [], watchTextChanges: false, minTextLength: 0 };
  const { events } = detectEvents(cotato, { hash: 'old', foundKeywords: [] }, page(html));
  assert.ok(events.some((e) => e.type === 'keyword'));
});

const filler = '<p>' + '활동 소개 문단입니다. '.repeat(30) + '</p>';

test('"모집기간이 아니에요" 문구가 사라지면 알린다', () => {
  const closed = detectEvents(sopt, undefined, page(`<p>아직 모집기간이 아니에요. 40기 모집은 3월에 시작돼요.</p>${filler}`));
  assert.equal(closed.events.length, 0);
  const open = detectEvents(sopt, closed.nextState, page(`<p>40기 모집 중! 지원하기</p>${filler}`));
  assert.ok(open.events.some((e) => e.type === 'disappear'));
});

test('글자가 거의 없는 페이지(자바스크립트 앱)는 거짓 "사라짐" 알림을 내지 않는다', () => {
  const shell = '<html><head><title>SOPT</title></head><body><div id="root"></div></body></html>';
  const first = detectEvents(sopt, undefined, page(shell));
  assert.deepEqual(first.events.map((e) => e.type), ['thin']);
  const second = detectEvents(sopt, first.nextState, page(shell));
  assert.equal(second.events.length, 0);
});

test('JSON API: 기수가 바뀌고 모집 일정이 새로 잡히면 알린다', () => {
  const soptApi = {
    id: 'sopt', name: 'SOPT', url: 'x', apiUrl: 'y', jsonFields: ['generation', 'recruitSchedule'],
    appearKeywords: ['"generation":40'], disappearKeywords: [], watchTextChanges: true, minTextLength: 0,
  };
  const toPage = (data) => {
    const { source, text } = jsonPage(data, soptApi.jsonFields);
    return { source, text, hash: hashText(text), checkedAt: 'now' };
  };
  const old = { generation: 39, name: '무시됨', recruitSchedule: [{ type: 'YB', schedule: { applicationStartTime: '2026-08-29T10:00' } }] };
  const first = detectEvents(soptApi, undefined, toPage(old));
  assert.equal(first.events.length, 0);
  const sameExceptIgnored = detectEvents(soptApi, first.nextState, toPage({ ...old, name: '바뀐 이름' }));
  assert.equal(sameExceptIgnored.events.length, 0);
  const next = { generation: 40, recruitSchedule: [{ type: 'YB', schedule: { applicationStartTime: '2027-03-01T10:00' } }] };
  const second = detectEvents(soptApi, first.nextState, toPage(next));
  assert.deepEqual(second.events.map((e) => e.type), ['keyword', 'changed']);
  assert.ok(second.events[1].preview.some((line) => line.includes('2027-03-01')));
});

test('내용이 바뀌면 새로 생긴 줄을 미리보기로 붙인다', () => {
  const first = detectEvents(mashup, undefined, page('<p>A</p><p>B</p>'));
  const second = detectEvents(mashup, first.nextState, page('<p>A</p><p>B</p><p>서류 접수 1월 31일</p>'));
  const changed = second.events.find((e) => e.type === 'changed');
  assert.deepEqual(changed.preview, ['서류 접수 1월 31일']);
});
