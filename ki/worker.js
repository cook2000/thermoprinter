/* Druckfrisch – KI-Bild-Worker für Cloudflare Workers AI (PoC)
 *
 * Läuft bei Cloudflare zwischen App und Bildmodell. Die Zugangsdaten bleiben hier,
 * die App (GitHub Pages, Tablet) kennt nur die Worker-Adresse und ein App-Token.
 *
 * Einstellungen im Cloudflare-Dashboard (siehe ANLEITUNG.md):
 *   Binding   AI               → Workers AI (Pflicht)
 *   Variable  ALLOWED_ORIGINS  → erlaubte Seiten, mit Komma getrennt,
 *                                z. B. "https://deinname.github.io,http://localhost:8000"
 *   Secret    APP_TOKEN        → frei gewähltes Passwort, das die App mitschickt
 *   Variable  DAILY_LIMIT      → optional, Bilder pro Tag (nur mit KV-Binding LIMITS)
 *   Binding   LIMITS           → optional, KV-Namespace für das Tageslimit
 *
 * Endpunkte:
 *   GET  /health    → {ok, models}
 *   POST /generate  → JSON {prompt, suffix, translate, model, steps, seed}
 *                     Antwort {image (data-URL), prompt, translated, model, ms, seed}
 */

const MODELS = {
  'flux-1-schnell': '@cf/black-forest-labs/flux-1-schnell',
  'lucid-origin': '@cf/leonardo/lucid-origin',
  'phoenix-1.0': '@cf/leonardo/phoenix-1.0',
};
const DEFAULT_MODEL = 'flux-1-schnell';

// Grober Wortfilter (Deutsch/Englisch): ein Wort im Prompt, das mit einem dieser Stämme beginnt, wird abgelehnt.
// Ersetzt keine Aufsicht durch Erwachsene.
const BLOCK = [
  'nackt', 'nackig', 'sex', 'porn', 'busen', 'unterwäsche', 'bikini', 'erotik',
  'blut', 'töte', 'leiche', 'mord', 'waffe', 'pistole', 'gewehr', 'messer', 'bombe', 'krieg', 'horror', 'zombie', 'teufel', 'hakenkreuz', 'nazi', 'droge', 'alkohol', 'zigarette', 'gruselig',
  'nude', 'naked', 'nsfw', 'breast', 'lingerie', 'blood', 'gore', 'kill', 'corpse', 'murder', 'weapon', 'gun', 'rifle', 'knife', 'bomb', 'war', 'devil', 'swastika', 'drug', 'cigarette', 'scary', 'creepy',
];
const blockedWord = text => {
  const words = String(text).toLowerCase().split(/[^a-zäöüß0-9]+/).filter(Boolean);
  for (const w of words) { const b = BLOCK.find(s => w.startsWith(s)); if (b) return b; }
  return null;
};

const json = (obj, status, cors) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...cors } });

function corsFor(req, env) {
  const origin = req.headers.get('origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = allowed.length === 0 || allowed.includes(origin);
  return {
    ok,
    headers: ok ? {
      'access-control-allow-origin': origin || '*',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type, x-app-token',
      'access-control-max-age': '86400',
      vary: 'origin',
    } : {},
  };
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function sniffType(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49) return 'image/webp';
  return 'image/png';
}
// Workers AI liefert je nach Modell JSON mit Base64 ({image}) oder Binärdaten (Stream)
async function toDataUrl(out) {
  if (out && typeof out.image === 'string') {
    const b = Uint8Array.from(atob(out.image.slice(0, 64)), c => c.charCodeAt(0));
    return `data:${sniffType(b)};base64,${out.image}`;
  }
  const bytes = new Uint8Array(await new Response(out).arrayBuffer());
  return `data:${sniffType(bytes)};base64,${toBase64(bytes)}`;
}

async function checkLimit(env) {
  const max = parseInt(env.DAILY_LIMIT || '0', 10);
  if (!max || !env.LIMITS) return { ok: true };
  const key = 'count-' + new Date().toISOString().slice(0, 10);
  const n = parseInt((await env.LIMITS.get(key)) || '0', 10);
  if (n >= max) return { ok: false, n, max };
  await env.LIMITS.put(key, String(n + 1), { expirationTtl: 60 * 60 * 48 });
  return { ok: true, n: n + 1, max };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), cors = corsFor(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: cors.ok ? 204 : 403, headers: cors.headers });
    if (!cors.ok) return json({ error: 'origin_not_allowed' }, 403, {});
    if (env.APP_TOKEN && req.headers.get('x-app-token') !== env.APP_TOKEN) return json({ error: 'bad_token' }, 401, cors.headers);

    if (url.pathname === '/health') return json({ ok: true, models: Object.keys(MODELS), ai: !!env.AI }, 200, cors.headers);
    if (url.pathname !== '/generate' || req.method !== 'POST') return json({ error: 'not_found' }, 404, cors.headers);
    if (!env.AI) return json({ error: 'no_ai_binding' }, 500, cors.headers);

    let body;
    try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors.headers); }
    const prompt = String(body.prompt || '').trim().slice(0, 400);
    const suffix = String(body.suffix || '').trim().slice(0, 600);
    if (!prompt) return json({ error: 'empty_prompt' }, 400, cors.headers);
    // Geprüft wird nur, was das Kind sagt/schreibt – die festen Ergänzungen enthalten bewusst Wörter wie „nothing scary“
    const hitWord = blockedWord(prompt);
    if (hitWord) return json({ error: 'blocked', word: hitWord }, 400, cors.headers);

    const lim = await checkLimit(env);
    if (!lim.ok) return json({ error: 'daily_limit', max: lim.max }, 429, cors.headers);

    const t0 = Date.now();
    let translated = null;
    try {
      if (body.translate) {
        const tr = await env.AI.run('@cf/meta/m2m100-1.2b', { text: prompt, source_lang: 'german', target_lang: 'english' });
        translated = (tr && tr.translated_text) || null;
      }
      const hitTr = translated && blockedWord(translated);
      if (hitTr) return json({ error: 'blocked', word: hitTr }, 400, cors.headers);

      const modelKey = MODELS[body.model] ? body.model : DEFAULT_MODEL;
      const full = [translated || prompt, suffix].filter(Boolean).join(', ');
      // Kein seed: FLUX.1 schnell lehnt ihn ab (Fehler 5006), jedes Bild ist ohnehin zufällig anders.
      const input = { prompt: full };
      if (modelKey === 'flux-1-schnell') input.steps = Math.max(1, Math.min(8, parseInt(body.steps, 10) || 4));
      else { input.width = 768; input.height = 1024; }
      // Lehnt ein Modell eine Einstellung ab („Additional … properties '/x'“), ohne sie nochmal versuchen
      let out, dropped = [];
      for (let tries = 0; ; tries++) {
        try { out = await env.AI.run(MODELS[modelKey], input); break; }
        catch (e) {
          const m = String((e && e.message) || e).match(/properties '\/(\w+)'/);
          if (!m || !(m[1] in input) || m[1] === 'prompt' || tries >= 3) throw e;
          delete input[m[1]]; dropped.push(m[1]);
        }
      }
      const image = await toDataUrl(out);
      return json({ image, prompt: full, translated, model: modelKey, ms: Date.now() - t0, dropped, today: lim.n || null }, 200, cors.headers);
    } catch (e) {
      return json({ error: 'ai_failed', message: String((e && e.message) || e).slice(0, 300) }, 502, cors.headers);
    }
  },
};
