// 페이지 분석과 변화 감지 로직. 네트워크 없이 테스트할 수 있도록 순수 함수로만 구성했다.
import { createHash } from 'node:crypto';

const BLOCK_TAGS =
  /<\/?(p|div|section|article|header|footer|main|nav|li|ul|ol|h[1-6]|br|tr|td|th|table|button|a)\b[^>]*>/gi;

// HTML에서 사람이 읽는 텍스트만 뽑아 줄 단위로 정리한다.
export function extractText(html) {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(BLOCK_TAGS, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');
}

// 키워드는 스크립트 안의 데이터(Next.js 등)까지 보도록 원본 HTML 전체에서 찾는다.
// JSON 안의 \uXXXX 이스케이프도 풀어서 한글 키워드를 놓치지 않게 한다.
export function searchableSource(html) {
  return decodeEntities(
    html.replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
  );
}

// 페이지 대신 JSON API를 볼 때: 필요한 필드만 골라서
// source(키워드 검색용, 한 줄)와 text(줄 단위 비교용)를 만든다.
export function jsonPage(data, fields) {
  const picked = fields?.length
    ? Object.fromEntries(fields.map((f) => [f, data?.[f] ?? null]))
    : data;
  return {
    source: JSON.stringify(picked),
    text: JSON.stringify(picked, null, 2),
  };
}

export function findKeywords(source, keywords) {
  return keywords.filter((kw) => source.includes(kw));
}

export function hashText(text) {
  return createHash('sha256').update(text).digest('hex');
}

// 이번에 새로 생긴 줄만 골라 알림에 미리보기로 붙인다.
export function newLines(oldText, newText, limit = 5) {
  const before = new Set((oldText ?? '').split('\n'));
  return newText
    .split('\n')
    .filter((line) => !before.has(line))
    .slice(0, limit)
    .map((line) => (line.length > 150 ? `${line.slice(0, 150)}…` : line));
}

// 이전 상태와 지금 페이지를 비교해 알릴 일(event)을 만든다.
// prev가 없으면 첫 확인이라 기준만 저장하고, 이미 공고가 떠 있는 경우만 알린다.
export function detectEvents(site, prev, page) {
  const events = [];
  const isFirstRun = !prev || !prev.hash;
  const found = findKeywords(page.source, site.appearKeywords ?? []);
  const stillThere = findKeywords(page.source, site.disappearKeywords ?? []);
  // 자바스크립트로만 그리는 페이지는 받아온 HTML에 글자가 거의 없다.
  // 이럴 때 "문구가 사라졌다"고 판단하면 거짓 알림이 되므로 그 검사는 건너뛴다.
  const thin = page.text.length < (site.minTextLength ?? 200);

  if (thin && isFirstRun) {
    events.push({
      type: 'thin',
      message:
        '받아온 페이지에 읽을 수 있는 글자가 거의 없어요. 자바스크립트로 그리는 페이지라 이 방식으로는 공고를 감지하지 못할 수 있어요.',
    });
  }

  for (const kw of found) {
    if (!(prev?.foundKeywords ?? []).includes(kw)) {
      events.push({ type: 'keyword', message: `'${kw}' 문구가 페이지에 새로 나타났어요.` });
    }
  }

  for (const kw of thin ? [] : site.disappearKeywords ?? []) {
    const wasThere = isFirstRun ? true : (prev.presentDisappearKeywords ?? []).includes(kw);
    if (wasThere && !stillThere.includes(kw)) {
      events.push({
        type: 'disappear',
        message: isFirstRun
          ? `첫 확인에서 '${kw}' 문구가 보이지 않아요. 이미 모집 중이거나 페이지 구조가 다를 수 있어요.`
          : `'${kw}' 문구가 사라졌어요. 모집이 시작됐을 수 있어요.`,
      });
    }
  }

  if (!isFirstRun && site.watchTextChanges && prev.hash !== page.hash) {
    const preview = newLines(prev.text, page.text);
    events.push({
      type: 'changed',
      message: '페이지 내용이 바뀌었어요.',
      preview,
    });
  }

  const nextState = {
    hash: page.hash,
    text: page.text,
    foundKeywords: found,
    presentDisappearKeywords: stillThere,
    lastChecked: page.checkedAt,
    consecutiveErrors: 0,
  };

  return { events, nextState, isFirstRun };
}

// 알림 메시지 하나로 묶는다. 디스코드 글자 수 제한(2000자)에 맞춰 자른다.
export function formatMessage(site, events) {
  const lines = [`📢 **${site.name}**`, site.url, ''];
  for (const ev of events) {
    lines.push(`• ${ev.message}`);
    for (const p of ev.preview ?? []) lines.push(`  > ${p}`);
  }
  const text = lines.join('\n');
  return text.length > 1900 ? `${text.slice(0, 1900)}…` : text;
}
