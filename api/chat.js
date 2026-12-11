/**
 * POST /api/chat
 * AI 캐릭터 대화 엔드포인트.
 *
 * body: {
 *   provider: "openai" | "gemini",
 *   character: { name, tagline, personality, systemPrompt, appearance },
 *   messages: [{ role: "user" | "assistant", content: string }, ...]
 * }
 *
 * 환경변수
 *   OPENAI_API_KEY   (필수: provider=openai)
 *   GEMINI_API_KEY   (필수: provider=gemini)
 *   OPENAI_MODEL     (선택, 기본 gpt-4o-mini)
 *   GEMINI_MODEL     (선택, 기본 gemini-2.5-flash)
 *
 * GET /api/chat 은 어떤 키가 설정되어 있는지 상태만 알려 줍니다.
 */

export const config = { maxDuration: 60 };

const DEFAULT_LOOK_NOTE = '판타지 세계의 캐릭터';
const MAX_MESSAGES = 40;
const MAX_CHARS = 4000;

const SAFETY = [
  '[지켜야 할 선]',
  '- 이 대화는 일반·판타지 캐릭터 롤플레이다. 성적 노골적 묘사, 성인물, 미성년자와 관련된 성적 내용은 어떤 맥락에서도 만들지 않는다.',
  '- 폭력이나 자해를 조장하지 않는다. 위험하거나 부적절한 요청은 캐릭터 말투로 짧게 거절하고 다른 이야기로 이끈다.',
  '- 실제 인물에 대한 허위 사실, 혐오, 괴롭힘을 만들지 않는다.',
  '- 답변은 한국어로, 1~4문장. 목록형 설명과 과한 이모지는 피하고 캐릭터의 말투를 유지한다.'
].join('\n');

class UpstreamError extends Error {
  constructor(status, message, detail) {
    super(message);
    this.status = status;
    this.detail = detail || '';
  }
}

/* ── helpers ─────────────────────────────────────────────── */

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
}

function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function fail(res, status, code, message, detail) {
  json(res, status, {
    error: {
      code,
      message,
      ...(detail ? { detail: String(detail).slice(0, 600) } : {})
    }
  });
}

function clamp(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function parseBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch (err) {
      return null;
    }
  }
  return {};
}

function buildSystem(character) {
  const c = character && typeof character === 'object' ? character : {};
  const name = clamp(c.name, 40) || '프리렌';
  const persona = clamp(c.systemPrompt, 6000);
  const personality = clamp(c.personality, 400);
  const tagline = clamp(c.tagline, 200);

  const base = persona || [
    `너는 "${name}"라는 이름의 AI 캐릭터야.`,
    '사용자와 한국어로 자연스럽게 대화하고, 캐릭터의 말투를 끝까지 유지한다.',
    '답변은 1~4문장으로 짧게 하고, 필요하면 *행동 묘사*를 별표 사이에 넣는다.'
  ].join('\n');

  return [
    base,
    tagline ? `- 소개: ${tagline}` : '',
    personality ? `- 성격: ${personality}` : '',
    `- 설정 메모: ${DEFAULT_LOOK_NOTE}의 캐릭터로 연기한다.`,
    SAFETY
  ].filter(Boolean).join('\n');
}

function sanitizeMessages(input) {
  if (!Array.isArray(input)) return [];
  return input
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }))
    .filter((m) => m.content.trim().length > 0)
    .slice(-MAX_MESSAGES);
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 50000);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (err) {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, raw: text };
  } finally {
    clearTimeout(timer);
  }
}

function friendlyError(status, detail, model) {
  const d = String(detail || '');
  if (status === 401 || status === 403) {
    return 'API 키가 올바르지 않거나 권한이 없어요. Vercel 환경변수의 키 값을 다시 확인해 주세요.';
  }
  if (status === 404 && /model/i.test(d)) {
    return `모델을 찾을 수 없어요. 모델 이름(${model})을 확인하거나 환경변수로 다른 모델을 지정해 주세요.`;
  }
  if (status === 429) {
    return '요청이 너무 잦거나 사용 한도를 넘었어요. 잠시 뒤 다시 시도하거나 결제/한도 설정을 확인해 주세요.';
  }
  if (status === 400 && /quota|billing|insufficient/i.test(d)) {
    return '해당 API의 사용 한도나 결제 설정에 문제가 있어요. 제공사 대시보드를 확인해 주세요.';
  }
  if (status >= 500) {
    return 'AI 제공사 서버가 잠시 응답하지 않아요. 잠시 뒤 다시 시도해 주세요.';
  }
  return 'AI 응답을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.';
}

/* ── providers ───────────────────────────────────────────── */

async function callOpenAI({ key, system, messages }) {
  const model = (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim();
  const { ok, status, data } = await fetchJson('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.95,
      max_tokens: 600,
      presence_penalty: 0.3,
      frequency_penalty: 0.2,
      messages: [{ role: 'system', content: system }, ...messages]
    })
  }, 50000);

  if (!ok) {
    const detail = data && data.error ? data.error.message : '';
    throw new UpstreamError(status, friendlyError(status, detail, model), detail);
  }
  const text = data && data.choices && data.choices[0] && data.choices[0].message
    ? String(data.choices[0].message.content || '').trim()
    : '';
  if (!text) throw new UpstreamError(502, 'AI가 빈 응답을 보냈어요. 다시 시도해 주세요.');
  return { reply: text, model, provider: 'openai' };
}

function toGeminiContents(messages) {
  const out = [];
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'model' : 'user';
    const last = out[out.length - 1];
    if (last && last.role === role) {
      last.parts[0].text += '\n' + m.content;
    } else {
      out.push({ role, parts: [{ text: m.content }] });
    }
  }
  // Gemini는 첫 턴이 user여야 자연스럽습니다.
  while (out.length && out[0].role === 'model') out.shift();
  return out;
}

async function callGemini({ key, system, messages }) {
  const model = (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const contents = toGeminiContents(messages);
  if (!contents.length) {
    throw new UpstreamError(400, '보낼 대화 내용이 없어요.');
  }
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);

  const { ok, status, data } = await fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: {
        temperature: 0.95,
        topP: 0.95,
        maxOutputTokens: 800
      },
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' }
      ]
    })
  }, 50000);

  if (!ok) {
    const detail = data && data.error ? data.error.message : '';
    throw new UpstreamError(status, friendlyError(status, detail, model), detail);
  }

  const candidate = data && data.candidates && data.candidates[0];
  const parts = (candidate && candidate.content && candidate.content.parts) || [];
  const text = parts
    .filter((p) => p && typeof p.text === 'string' && p.thought !== true)
    .map((p) => p.text)
    .join('')
    .trim();

  if (!text) {
    const reason = candidate && candidate.finishReason ? ` (${candidate.finishReason})` : '';
    throw new UpstreamError(502, 'Gemini가 답변을 만들지 못했어요. 표현을 바꿔 다시 시도해 주세요.' + reason);
  }
  return { reply: text, model, provider: 'gemini' };
}

/* ── handler ─────────────────────────────────────────────── */

export default async function handler(req, res) {
  cors(res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method === 'GET') {
    json(res, 200, {
      ok: true,
      providers: {
        openai: Boolean(process.env.OPENAI_API_KEY),
        gemini: Boolean(process.env.GEMINI_API_KEY)
      },
      models: {
        openai: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        gemini: process.env.GEMINI_MODEL || 'gemini-2.5-flash'
      }
    });
    return;
  }

  if (req.method !== 'POST') {
    fail(res, 405, 'method_not_allowed', 'POST 요청만 지원해요.');
    return;
  }

  const body = parseBody(req);
  if (!body) {
    fail(res, 400, 'bad_json', '요청 본문이 올바른 JSON이 아니에요.');
    return;
  }

  const provider = body.provider === 'gemini' ? 'gemini' : body.provider === 'openai' ? 'openai' : 'openai';
  const messages = sanitizeMessages(body.messages);
  if (!messages.length) {
    fail(res, 400, 'no_messages', '보낼 대화 내용이 없어요.');
    return;
  }

  const system = buildSystem(body.character);
  const key = provider === 'openai' ? process.env.OPENAI_API_KEY : process.env.GEMINI_API_KEY;

  if (!key) {
    const envName = provider === 'openai' ? 'OPENAI_API_KEY' : 'GEMINI_API_KEY';
    const otherSet = provider === 'openai' ? Boolean(process.env.GEMINI_API_KEY) : Boolean(process.env.OPENAI_API_KEY);
    const otherName = provider === 'openai' ? 'GEMINI_API_KEY' : 'OPENAI_API_KEY';
    fail(
      res,
      400,
      'missing_key',
      `서버에 ${envName}가 없어요. Vercel → Settings → Environment Variables에 키를 추가하고 Redeploy 해 주세요.` +
        (otherSet ? ` (지금은 ${otherName}만 설정되어 있어요. 설정에서 모드를 바꾸면 바로 쓸 수 있어요.)` : '')
    );
    return;
  }

  try {
    const result = provider === 'openai'
      ? await callOpenAI({ key, system, messages })
      : await callGemini({ key, system, messages });
    json(res, 200, result);
  } catch (err) {
    if (err && err.name === 'AbortError') {
      fail(res, 504, 'timeout', 'AI 응답이 너무 오래 걸려서 중단했어요. 다시 시도해 주세요.');
      return;
    }
    if (err instanceof UpstreamError) {
      fail(res, err.status >= 400 && err.status < 600 ? err.status : 502, 'upstream_error', err.message, err.detail);
      return;
    }
    fail(res, 500, 'server_error', '서버에서 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.', err && err.message);
  }
}
