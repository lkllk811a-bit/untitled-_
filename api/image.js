/**
 * POST /api/image
 * 캐릭터 사진 생성 엔드포인트.
 *
 * body: {
 *   provider: "openai" | "gemini",
 *   prompt: string,               // 장면 설명
 *   character: { name, appearance }
 * }
 *
 * 응답: { image: "data:image/png;base64,...", provider, model }
 *
 * 환경변수
 *   OPENAI_API_KEY      (gpt-image-1 / dall-e-3)
 *   GEMINI_API_KEY      (gemini 이미지 모델, OpenAI 키가 없을 때 대체)
 *   OPENAI_IMAGE_MODEL  (선택, 기본 gpt-image-1)
 *   GEMINI_IMAGE_MODEL  (선택, 기본 gemini-2.5-flash-image)
 *   IMAGE_SIZE          (선택, 기본 1024x1024 — 응답 크기 제한 때문에 정사각형 권장)
 *   IMAGE_QUALITY       (선택, 기본 medium)
 */

export const config = { maxDuration: 60 };

const DEFAULT_LOOK = 'a calm elf mage woman with long silver-white twintails, green eyes, pointed ears, ' +
  'wearing a white coat with gold trim over a black-and-white striped shirt, holding a golden staff';

const STYLE = [
  'Anime illustration, soft painterly lighting, detailed character art, cinematic composition,',
  'original character design (not a real person), tasteful and fully clothed, safe for work,',
  'no text, no watermark, no signature, no logo.'
].join(' ');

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
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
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

function buildPrompt(scene, character) {
  const c = character && typeof character === 'object' ? character : {};
  const look = clamp(c.appearance, 700) || DEFAULT_LOOK;
  const name = clamp(c.name, 40);
  const place = clamp(scene, 800) || 'standing quietly under a starry night sky';
  return `${STYLE} Character${name ? ` (${name})` : ''}: ${look}. Scene: ${place}.`;
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs || 55000);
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
    return 'API 키가 올바르지 않거나 이미지 생성 권한이 없어요. Vercel 환경변수와 결제 설정을 확인해 주세요.';
  }
  if (status === 404) {
    return `이미지 모델(${model})을 사용할 수 없어요. 환경변수 OPENAI_IMAGE_MODEL 또는 GEMINI_IMAGE_MODEL로 모델을 지정해 주세요.`;
  }
  if (status === 429) {
    return '사진 생성 요청이 너무 잦거나 사용 한도를 넘었어요. 잠시 뒤 다시 시도해 주세요.';
  }
  if (status === 400 && /safety|content|policy|moderation/i.test(d)) {
    return '이 장면은 안전 정책상 만들 수 없어요. 표현을 부드럽게 바꿔 다시 요청해 주세요.';
  }
  if (status >= 500) {
    return '이미지 생성 서버가 잠시 응답하지 않아요. 잠시 뒤 다시 시도해 주세요.';
  }
  return '사진을 만들지 못했어요. 장면 설명을 바꿔 다시 시도해 주세요.';
}

/* ── OpenAI image ────────────────────────────────────────── */

function mapDalleSize(size) {
  if (size === '1024x1536') return '1024x1792';
  if (size === '1536x1024') return '1792x1024';
  return '1024x1024';
}

async function callOpenAIImage({ key, prompt, model, size, quality }) {
  const isDalle = model.startsWith('dall-e');
  const body = {
    model,
    prompt,
    n: 1,
    size: isDalle ? mapDalleSize(size) : size
  };
  if (isDalle) {
    body.quality = 'standard';
    body.response_format = 'b64_json';
  } else {
    if (quality) body.quality = quality;
  }

  const { ok, status, data } = await fetchJson('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`
    },
    body: JSON.stringify(body)
  }, 55000);

  if (!ok) {
    const detail = data && data.error ? data.error.message : '';
    throw new UpstreamError(status, friendlyError(status, detail, model), detail);
  }

  const item = data && Array.isArray(data.data) ? data.data[0] : null;
  if (!item) throw new UpstreamError(502, '이미지 응답이 비어 있어요. 다시 시도해 주세요.');

  if (item.b64_json) {
    return { image: `data:image/png;base64,${item.b64_json}`, provider: 'openai', model };
  }
  if (item.url) {
    return { image: item.url, provider: 'openai', model };
  }
  throw new UpstreamError(502, '이미지 주소를 받지 못했어요. 다시 시도해 주세요.');
}

/* ── Gemini image ────────────────────────────────────────── */

async function callGeminiImageOnce({ key, prompt, model }) {
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' +
    encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key);

  const { ok, status, data } = await fetchJson(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] }
    })
  }, 55000);

  if (!ok) {
    const detail = data && data.error ? data.error.message : '';
    throw new UpstreamError(status, friendlyError(status, detail, model), detail);
  }

  const candidate = data && data.candidates && data.candidates[0];
  const parts = (candidate && candidate.content && candidate.content.parts) || [];
  for (const part of parts) {
    const inline = part && (part.inlineData || part.inline_data);
    if (inline && inline.data) {
      const mime = inline.mimeType || inline.mime_type || 'image/png';
      return { image: `data:${mime};base64,${inline.data}`, provider: 'gemini', model };
    }
  }
  const reason = candidate && candidate.finishReason ? ` (${candidate.finishReason})` : '';
  throw new UpstreamError(502, 'Gemini가 사진을 만들지 못했어요. 장면 설명을 바꿔 다시 시도해 주세요.' + reason);
}

async function callGeminiImage({ key, prompt }) {
  const primary = (process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image').trim();
  const models = [primary];
  if (!process.env.GEMINI_IMAGE_MODEL && primary !== 'gemini-2.5-flash-image-preview') {
    models.push('gemini-2.5-flash-image-preview');
  }
  let lastError = null;
  for (const model of models) {
    try {
      return await callGeminiImageOnce({ key, prompt, model });
    } catch (err) {
      lastError = err;
      if (!(err instanceof UpstreamError) || err.status !== 404) break;
    }
  }
  throw lastError || new UpstreamError(502, '사진을 만들지 못했어요.');
}

/* ── handler ─────────────────────────────────────────────── */

export default async function handler(req, res) {
  cors(res);

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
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

  const scene = clamp(body.prompt, 800);
  if (!scene) {
    fail(res, 400, 'no_prompt', '어떤 장면을 그릴지 알려 주세요.');
    return;
  }

  const provider = body.provider === 'gemini' ? 'gemini' : 'openai';
  const prompt = buildPrompt(scene, body.character);
  const size = (process.env.IMAGE_SIZE || '1024x1024').trim();
  const quality = (process.env.IMAGE_QUALITY || 'medium').trim();

  const openaiKey = process.env.OPENAI_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  if (!openaiKey && !geminiKey) {
    fail(res, 400, 'missing_key',
      '서버에 OPENAI_API_KEY가 없어요. Vercel → Settings → Environment Variables에 키를 추가하고 Redeploy 해 주세요. ' +
      '(GEMINI_API_KEY만 있어도 Gemini 이미지 모델로 시도할 수 있어요.)');
    return;
  }

  try {
    if (provider === 'gemini' && geminiKey) {
      try {
        const result = await callGeminiImage({ key: geminiKey, prompt });
        json(res, 200, result);
        return;
      } catch (err) {
        if (!openaiKey) throw err;
        const result = await callOpenAIImage({
          key: openaiKey,
          prompt,
          model: (process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1').trim(),
          size,
          quality
        });
        json(res, 200, { ...result, note: 'Gemini 이미지 대신 OpenAI로 생성했어요.' });
        return;
      }
    }

    if (!openaiKey) {
      fail(res, 400, 'missing_key',
        'OpenAI 모드의 사진 생성에는 OPENAI_API_KEY가 필요해요. 설정에서 Gemini 모드로 바꾸거나 OpenAI 키를 추가해 주세요.');
      return;
    }

    const model = (process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1').trim();
    try {
      const result = await callOpenAIImage({ key: openaiKey, prompt, model, size, quality });
      json(res, 200, result);
    } catch (err) {
      // gpt-image-1을 쓸 수 없는 계정이면 dall-e-3로 한 번 더 시도합니다.
      const canFallback = !process.env.OPENAI_IMAGE_MODEL &&
        model !== 'dall-e-3' &&
        err instanceof UpstreamError &&
        (err.status === 400 || err.status === 404);
      if (!canFallback) throw err;
      const result = await callOpenAIImage({
        key: openaiKey,
        prompt,
        model: 'dall-e-3',
        size,
        quality
      });
      json(res, 200, { ...result, note: 'gpt-image-1 대신 dall-e-3로 생성했어요.' });
    }
  } catch (err) {
    if (err && err.name === 'AbortError') {
      fail(res, 504, 'timeout', '사진 생성이 너무 오래 걸려서 중단했어요. 다시 시도해 주세요.');
      return;
    }
    if (err instanceof UpstreamError) {
      const status = err.status >= 400 && err.status < 600 ? err.status : 502;
      fail(res, status, 'upstream_error', err.message, err.detail);
      return;
    }
    fail(res, 500, 'server_error', '사진을 만드는 중에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.', err && err.message);
  }
}
