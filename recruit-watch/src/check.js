// 실행: node src/check.js            → 확인 후 알림을 보내고 state.json을 저장
//       node src/check.js --dry-run  → 결과만 출력 (알림 X, 저장 X)
import { readFile, writeFile } from 'node:fs/promises';
import { detectEvents, extractText, formatMessage, hashText, jsonPage, searchableSource } from './lib.js';

const ROOT = new URL('../', import.meta.url);
const STATE_FILE = new URL('state.json', ROOT);
const SITES_FILE = new URL('sites.json', ROOT);
const DRY_RUN = process.argv.includes('--dry-run');
const ERROR_ALERT_AFTER = 3; // 연속으로 이만큼 실패하면 한 번 알린다

async function readJson(url, fallback) {
  try {
    return JSON.parse(await readFile(url, 'utf8'));
  } catch {
    return fallback;
  }
}

async function fetchPage(site) {
  const res = await fetch(site.apiUrl ?? site.url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; recruit-watch/1.0; +https://github.com)',
      'Accept-Language': 'ko-KR,ko;q=0.9',
      Accept: site.apiUrl ? 'application/json' : 'text/html',
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  let source, text;
  if (site.apiUrl) {
    ({ source, text } = jsonPage(await res.json(), site.jsonFields));
  } else {
    const html = await res.text();
    source = searchableSource(html);
    text = extractText(html);
  }
  return { source, text, hash: hashText(text), checkedAt: new Date().toISOString() };
}

async function sendDiscord(content) {
  const url = process.env.DISCORD_WEBHOOK_URL;
  if (!url) return false;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  if (!res.ok) console.error(`  디스코드 전송 실패: HTTP ${res.status}`);
  return res.ok;
}

// GitHub Actions에서 돌 때는 저장소에 이슈를 만들어 GitHub 앱/메일로도 알림이 오게 한다.
async function createIssue(title, body) {
  const token = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (!token || !repo) return false;
  const owner = process.env.GITHUB_REPOSITORY_OWNER;
  const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ title, body: owner ? `@${owner}\n\n${body}` : body }),
  });
  if (!res.ok) console.error(`  이슈 생성 실패: HTTP ${res.status}`);
  return res.ok;
}

async function notify(title, content) {
  console.log(`\n${content}\n`);
  if (DRY_RUN) return;
  const results = await Promise.allSettled([sendDiscord(content), createIssue(title, content)]);
  const sent = results.some((r) => r.status === 'fulfilled' && r.value);
  if (!sent) console.warn('  ⚠ 알림 채널이 설정되지 않았어요. README의 설정 방법을 확인하세요.');
}

async function main() {
  const sites = await readJson(SITES_FILE, []);
  const state = await readJson(STATE_FILE, {});

  for (const site of sites) {
    if (site.enabled === false) {
      console.log(`[${site.name}] 꺼져 있음 (sites.json의 enabled 참고)`);
      continue;
    }
    console.log(`[${site.name}] ${site.url}`);
    const prev = state[site.id];

    let page;
    try {
      page = await fetchPage(site);
    } catch (err) {
      const errors = (prev?.consecutiveErrors ?? 0) + 1;
      console.error(`  페이지를 불러오지 못했어요 (${errors}회 연속): ${err.message}`);
      state[site.id] = { ...prev, consecutiveErrors: errors, lastError: err.message };
      if (errors === ERROR_ALERT_AFTER) {
        await notify(
          `[확인 필요] ${site.name} 페이지 접속 실패`,
          formatMessage(site, [
            { message: `페이지를 ${errors}번 연속으로 못 불러왔어요 (${err.message}). 주소가 바뀌었는지 확인해 주세요.` },
          ])
        );
      }
      continue;
    }

    const { events, nextState, isFirstRun } = detectEvents(site, prev, page);
    state[site.id] = nextState;

    if (isFirstRun) console.log('  첫 확인: 기준 상태를 저장했어요.');
    if (events.length === 0) {
      console.log('  변화 없음');
      continue;
    }
    await notify(`[모집 알림] ${site.name}`, formatMessage(site, events));
  }

  if (!DRY_RUN) await writeFile(STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
