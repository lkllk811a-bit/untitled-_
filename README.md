# 프리렌 · AI 캐릭터 채팅 (웹 프로토타입)

천 년을 살아온 엘프 마법사 **프리렌**과 대화하고, 말로 부탁하면 **사진까지 그려 주는** AI 캐릭터 채팅 웹앱입니다.
제타(Zeta)·베이글챗 같은 서비스의 핵심 구조(채팅 화면 + 캐릭터 프롬프트 + LLM API + 이미지 API)를 그대로 담았고, **API 키만 넣으면 바로 돌아가도록** 만들었습니다.

- 미니앱이 아니라 **독립된 웹 프로젝트**입니다. Vercel 무료 플랜에 그대로 올리면 됩니다.
- **데모 모드**는 키가 없어도 바로 대화되고 예시 사진 3장을 보여 줍니다.
- **실제 AI 모드**는 OpenAI 또는 Gemini 중 골라서 연결합니다. 키는 서버(환경변수)에만 두고 브라우저로 내려보내지 않습니다.

---

## 1. 지금 바로 체험하기 (키 없이)

`public/index.html`을 브라우저로 열면 **데모 모드**로 시작합니다.

- 말을 걸면 프리렌 말투로 대답합니다. (준비된 대사 엔진)
- 📷 버튼 또는 `/사진 밤하늘` 처럼 입력하면 준비된 예시 사진을 보여 줍니다.
- 대화는 브라우저 `localStorage`에 저장되어 새로고침해도 남아 있습니다.
- 우측 상단 톱니바퀴(설정)에서 이름·성격·시스템 프롬프트·외형을 바꿀 수 있습니다.

> 파일을 그냥 열면(`file://`) 서버가 없으므로 **실제 AI 모드는 동작하지 않습니다.** 실제 AI는 아래처럼 Vercel에 올린 뒤에 켜집니다.

---

## 2. 폴더 구조

```
frieren-chat-app/
├─ public/                 # 화면 (Vercel이 그대로 정적 서빙)
│  ├─ index.html           # 채팅 UI 전체 (HTML + CSS + JS 한 파일)
│  ├─ avatar.png           # 캐릭터 아바타 (프리렌 스타일)
│  ├─ avatar-thumb.jpg     # 말풍선용 작은 아바타
│  ├─ avatar.mp4           # 눈 깜빡·머리 흔들리는 애니메이션 아바타 (데스크톱 카드)
│  ├─ avatar-poster.jpg    # 영상 포스터
│  ├─ demo-night.jpg       # 데모 모드 예시 사진 ①
│  ├─ demo-meadow.jpg      # 데모 모드 예시 사진 ②
│  └─ favicon.svg
├─ api/
│  ├─ chat.js              # POST /api/chat  — OpenAI gpt-4o-mini / Gemini 2.5-flash
│  └─ image.js             # POST /api/image — gpt-image-1 / dall-e-3 (Gemini 이미지 대체 지원)
├─ vercel.json             # 라우팅·함수 시간·캐시 설정
├─ package.json
└─ README.md
```

---

## 3. Vercel에 올리기 (무료, 3단계)

### 준비물
- Vercel 계정 (GitHub 또는 Google 계정으로 로그인)
- AI 키 **하나 이상**
  - OpenAI: <https://platform.openai.com/api-keys> → `OPENAI_API_KEY` (대화 + 사진 모두 가능)
  - Google Gemini: <https://aistudio.google.com/apikey> → `GEMINI_API_KEY` (대화, 사진은 Gemini 이미지 모델로 시도)

### ① 프로젝트 올리기 — 둘 중 편한 방법
**A. GitHub로 올리기 (추천)**
1. GitHub에 새 저장소를 만듭니다.
2. 이 폴더의 파일을 그대로 올립니다. (`public/`, `api/`, `vercel.json`, `package.json`)
3. <https://vercel.com/new> → **Import Git Repository** → 방금 만든 저장소 선택 → **Deploy**.

**B. 터미널에서 바로 올리기 (PC)**
```bash
cd frieren-chat-app
npx vercel        # 처음 실행하면 로그인 → 프로젝트 이름 확인 → Enter
npx vercel --prod # 실제 배포 주소 만들기
```

### ② 환경변수에 키 넣기
Vercel 프로젝트 → **Settings → Environment Variables** 에서 추가합니다.

| 이름 | 값 | 필요한 모드 |
| --- | --- | --- |
| `OPENAI_API_KEY` | `sk-...` | OpenAI 모드 (대화+사진) |
| `GEMINI_API_KEY` | `AIza...` | Gemini 모드 (대화) |
| `OPENAI_MODEL` | (선택) 기본 `gpt-4o-mini` | OpenAI 대화 모델 변경 |
| `GEMINI_MODEL` | (선택) 기본 `gemini-2.5-flash` | Gemini 대화 모델 변경 |
| `OPENAI_IMAGE_MODEL` | (선택) 기본 `gpt-image-1` | 사진 모델 변경 (`dall-e-3` 가능) |
| `GEMINI_IMAGE_MODEL` | (선택) 기본 `gemini-2.5-flash-image` | Gemini 사진 모델 |
| `IMAGE_QUALITY` | (선택) 기본 `medium` | `low` / `medium` / `high` |
| `IMAGE_SIZE` | (선택) 기본 `1024x1024` | 응답 크기 제한 때문에 정사각형 권장 |

### ③ 다시 배포
환경변수는 **배포 후에 추가하면 기존 배포에 적용되지 않습니다.**
**Deployments → 맨 위 배포 → ⋯ → Redeploy** 를 한 번 눌러 주세요.

### ④ 확인
- 배포 주소를 폰이나 PC에서 엽니다.
- 우측 상단 **모드 배지(데모 모드)** → 설정 → **OpenAI** 또는 **Gemini** 선택 → 저장.
- 설정 화면의 **서버 키 상태**에 `OPENAI_API_KEY 설정됨` 처럼 표시되면 준비 완료입니다.
- 대화를 보내 보고, 📷 버튼으로 사진도 한 장 만들어 보세요. (사진은 보통 10~40초)

---

## 4. 사용법

| 기능 | 방법 |
| --- | --- |
| 대화 | 입력창에 쓰고 **Enter** (줄바꿈은 Shift+Enter) |
| 사진 요청 | 입력창 옆 **📷 버튼** → 장면 입력, 또는 `/사진 별이 쏟아지는 밤` |
| 캐릭터 바꾸기 | 설정 → 이름 / 한 줄 소개 / 성격 / **시스템 프롬프트** / **외형 설명** |
| 아바타 바꾸기 | 설정 → 아바타 이미지 경로 또는 URL |
| 대화 지우기 | 설정 → 대화 초기화 (또는 `/초기화`) |
| 아바타 크게 보기 | 데스크톱 왼쪽 카드 / 모바일 상단 프로필 사진 클릭 (움직이는 영상) |

- **데모 모드**: 키 없이 체험. 대사는 `index.html` 안의 `DEMO_RULES` 배열에, 예시 사진은 `DEMO_PHOTOS`에 있습니다. 자유롭게 늘릴 수 있어요.
- **실제 AI 모드**: 서버가 캐릭터 프롬프트 + 최근 대화 40개를 LLM에 보내고 답을 받아옵니다. 사진은 장면 설명 + 캐릭터 외형 + 화풍 지시를 이미지 API로 보냅니다.
- 대화 기록은 브라우저에만 저장됩니다. (서버 DB 없음)

---

## 5. 안전 기준

일반·판타지 캐릭터 롤플레이 기준으로 동작합니다.

- 성인물, 노골적 성적 묘사, 미성년자 관련 성적 내용은 만들지 않습니다.
- 폭력·자해 조장, 실제 인물에 대한 허위 사실·괴롭힘도 거절합니다.
- 이 선은 `api/chat.js`의 `SAFETY` 문구와 Gemini `safetySettings`, 이미지 프롬프트의 `safe for work` 지시로 이중으로 걸어 두었습니다.
- 필요하면 `public/index.html`의 기본 시스템 프롬프트에도 같은 취지를 적어 두었으니, 캐릭터를 바꿔도 선은 유지됩니다.

---

## 6. 동작 방식 메모 (개발자용)

**대화 요청**
```bash
curl -X POST https://<배포주소>/api/chat \
  -H 'Content-Type: application/json' \
  -d '{
    "provider": "openai",
    "character": {"name":"프리렌","personality":"담담하다","systemPrompt":"너는 프리렌이야..."},
    "messages": [{"role":"user","content":"안녕"}]
  }'
```
응답: `{ "reply": "...", "model": "gpt-4o-mini", "provider": "openai" }`
`GET /api/chat` 은 어떤 키가 설정돼 있는지(`{ providers: { openai: true, gemini: false } }`)만 알려 줍니다.

**사진 요청**
```bash
curl -X POST https://<배포주소>/api/image \
  -H 'Content-Type: application/json' \
  -d '{"provider":"openai","prompt":"별이 쏟아지는 밤, 마법 연습","character":{"name":"프리렌","appearance":"은발 쌍둥이 머리, 초록 눈..."}}'
```
응답: `{ "image": "data:image/png;base64,...", "provider": "openai", "model": "gpt-image-1" }`

**알아 둘 제약**
- Vercel 함수 응답 크기 제한(약 4.5MB) 때문에 사진은 기본 **1024×1024**로 만듭니다. 세로 사진을 쓰려면 `IMAGE_SIZE=1024x1536` 로 바꿀 수 있지만 응답이 커져 실패할 수 있어요.
- 함수 실행 시간은 최대 60초입니다. 사진이 오래 걸리면 실패할 수 있으니 다시 시도해 주세요.
- 브라우저에는 사진을 **760px JPEG로 줄여서** 저장합니다. `localStorage` 용량(약 5MB)이 차면 오래된 사진부터 자동으로 정리됩니다.
- API 키는 절대 `index.html`에 넣지 마세요. 이 프로젝트는 키를 서버에서만 읽습니다.
- 이미지 생성은 호출할 때마다 제공사 요금이 나갑니다. (OpenAI는 장당 과금, 요금은 <https://openai.com/api/pricing> 참고)

---

## 7. 다음 단계 아이디어

- 스트리밍 응답(글자가 실시간으로 찍히는 효과)
- Supabase/Firebase로 로그인 + 대화 서버 저장 (기기 바뀌어도 이어지기)
- 캐릭터 여러 개 만들고 목록에서 고르기
- 음성(TTS)으로 프리렌 목소리 듣기
- 대화 내용 내보내기(JSON/텍스트), 즐겨찾기한 사진 갤러리

---

## 8. 문제 해결

| 증상 | 확인할 것 |
| --- | --- |
| 데모로만 동작 | 설정에서 OpenAI/Gemini 모드로 바꿨는지, 배포 후 Redeploy 했는지 |
| `서버에 OPENAI_API_KEY가 없어요` | Settings → Environment Variables 이름 철자, 값, Production 환경 체크 |
| `API 키가 올바르지 않거나...` | 키 앞뒤 공백, 폐기된 키인지, 결제/크레딧 등록 여부 |
| `모델을 찾을 수 없어요` | `OPENAI_MODEL`/`GEMINI_MODEL` 값 확인 |
| 사진이 안 나옴 | OpenAI 키 + 결제 크레딧 확인, `IMAGE_QUALITY=low`로 시도 |
| 60초 타임아웃 | 잠시 뒤 재시도, 또는 사진 크기·품질 낮추기 |

---

### 확인한 범위
- `index.html` 인라인 스크립트와 `api/chat.js`, `api/image.js`의 **문법 검사**를 통과했습니다.
- 두 API는 **모의(mock) 응답 테스트**로 정상 응답·키 없음·업스트림 오류 처리를 확인했습니다.
- 실제 OpenAI/Gemini 키로의 호출은 키가 없어 확인하지 못했으므로, 배포 후 한 번씩 대화와 사진을 테스트해 주세요.
