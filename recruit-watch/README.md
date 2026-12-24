# recruit-watch

IT 연합 동아리 모집 페이지를 하루 두 번 확인하고, 새 기수 공고가 뜨면 디스코드와 GitHub로 알려주는 봇입니다.
서버 없이 GitHub Actions에서 무료로 돌아갑니다.

## 어떻게 동작하나

1. GitHub Actions가 한국 시간 09:07, 18:07에 `src/check.js`를 실행합니다.
2. `sites.json`에 적힌 페이지를 가져와서 아래 세 가지를 확인합니다.
   - **나타난 문구**: `17th`, `15기`처럼 새 기수 번호가 처음 보이면 알림
   - **사라진 문구**: "아직 모집기간이 아니에요" 같은 문구가 없어지면 알림
   - **내용 변경**: 페이지 글자가 바뀌면 새로 생긴 줄을 미리보기로 붙여 알림
3. 확인 결과를 `state.json`에 저장하고 커밋합니다. 같은 공고로 두 번 알리지 않습니다.
4. 같은 페이지를 3번 연속 못 불러오면 "주소가 바뀌었는지 확인하라"고 한 번 알립니다.

## 설정 (10분)

1. **GitHub에 새 저장소를 만들고** 이 폴더의 파일을 그대로 올립니다. (`.github` 폴더도 꼭 포함)
2. **디스코드 웹훅 만들기**
   - 알림 받을 디스코드 서버(혼자 쓰는 서버도 OK) → 채널 설정 → 연동 → 웹후크 → 새 웹후크 → URL 복사
3. **저장소에 웹훅 등록**
   - 저장소 Settings → Secrets and variables → Actions → New repository secret
   - Name: `DISCORD_WEBHOOK_URL`, Secret: 복사한 URL
4. **처음 한 번 직접 실행**
   - Actions 탭 → "동아리 모집 공고 확인" → Run workflow
   - 로그에서 각 사이트가 `첫 확인: 기준 상태를 저장했어요`로 나오면 성공입니다.

디스코드를 안 쓰면 3번은 건너뛰어도 됩니다. 알림이 저장소 **이슈**로도 올라오고, 이슈에 본인이 멘션되므로 GitHub 앱/메일로 알림이 옵니다.

> 4번에서 "state.json을 push하지 못했다"는 오류가 나면: Settings → Actions → General → Workflow permissions를 **Read and write permissions**로 바꿔주세요.

## 사이트 추가·수정

`sites.json`에 항목을 추가하면 됩니다.

```json
{
  "id": "yapp",
  "name": "YAPP 다음 기수",
  "url": "https://example.com/recruit",
  "appearKeywords": ["30기"],
  "disappearKeywords": ["모집 기간이 아닙니다"],
  "watchTextChanges": true
}
```

- `id`: 영어로 된 고유 이름 (state.json 키로 쓰임)
- `appearKeywords`: 새로 보이면 알릴 문구
- `disappearKeywords`: 사라지면 알릴 문구
- `watchTextChanges`: 내용이 조금만 바뀌어도 알릴지 (시끄러우면 `false`)
- `apiUrl`, `jsonFields`: 페이지 대신 JSON API를 볼 때 주소와 비교할 필드
- `enabled`: `false`면 건너뜀

## 로컬에서 실행

```bash
npm test             # 감지 로직 테스트
npm run check:dry    # 실제 페이지 확인 (알림 X, 저장 X)
```

Node.js 20 이상이면 되고, 설치할 패키지는 없습니다.

## 알아둘 점

- **자바스크립트로 그리는 페이지**는 받아온 HTML에 글자가 거의 없어서 그대로는 감지할 수 없습니다. 첫 실행 때 "읽을 수 있는 글자가 거의 없어요" 알림이 오면 이 경우입니다. 해결 방법은 두 가지입니다.
  - 같은 사이트 안에서 서버가 글자를 그려 보내는 페이지를 찾기. 코테이토는 메인(`/`)은 비어 있지만 모집공고(`/recruit`)는 글자가 내려와서 그쪽을 봅니다.
  - 페이지가 뒤에서 부르는 공개 API를 직접 보기. 브라우저 개발자 도구의 Network 탭에서 찾을 수 있습니다. SOPT는 `https://api.sopt.org/v2/homepage/recruit`에서 기수(`generation`)와 모집 일정(`recruitSchedule`)을 받아오므로, `apiUrl`과 `jsonFields`로 그 값만 비교합니다. 기수가 40이 되거나 일정이 바뀌면 알립니다.
- 사이트가 구조나 API 주소를 바꾸면 감지가 멈출 수 있습니다. 3번 연속으로 못 불러오면 알림이 옵니다.
- **인스타그램이나 에브리타임에만 올라오는 공고(KUIT 등)는 감지할 수 없습니다.**
- GitHub는 **60일 동안 저장소에 활동이 없으면 예약 실행을 멈춥니다.** 공고가 한동안 안 바뀌면 state.json 커밋도 없으니, 두 달에 한 번쯤 Actions 탭에서 다시 켜주세요.
- 예약 실행은 GitHub 사정에 따라 몇 분~몇십 분 늦어질 수 있습니다.

## 구조

```
.github/workflows/check.yml   예약 실행 설정
sites.json                    확인할 사이트 목록
src/lib.js                    HTML → 텍스트 변환, 변화 감지 (순수 함수)
src/check.js                  페이지 가져오기, 알림 보내기, 상태 저장
test/lib.test.js              감지 로직 테스트 (node:test)
state.json                    마지막 확인 상태 (자동 생성)
```
