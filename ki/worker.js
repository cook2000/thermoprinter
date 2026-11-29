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
 *   POST /translate → JSON {prompt, translate} → {translated, via, ms}  (nur übersetzen)
 *   POST /generate  → JSON {prompt, suffix, translate, english?, model, steps}
 *                     Antwort {image (data-URL), prompt, translated, via, model, ms, dropped}
 *   translate: "off" | "simple" | "smart" | "vivid"; english = von Hand korrigierte Übersetzung
 *   Variable  TRANSLATE_MODEL → optional, anderes Sprachmodell für die Übersetzung
 *   Variable  SAFETY_CHECK    → "off" schaltet die Prüfung mit Llama Guard ab (Standard: an)
 */

const MODELS = {
  'flux-1-schnell': '@cf/black-forest-labs/flux-1-schnell',
  'lucid-origin': '@cf/leonardo/lucid-origin',
  'phoenix-1.0': '@cf/leonardo/phoenix-1.0',
};
const DEFAULT_MODEL = 'flux-1-schnell';

// Grober Wortfilter (Deutsch/Englisch). Ersetzt keine Aufsicht durch Erwachsene.
// STEMS: Wort beginnt damit (fängt auch „Blutbad“, „Waffenladen“). WORDS: nur das ganze Wort,
// weil der Anfang auch harmlose Wörter träfe (war → warm, kill → killer whale, gun → Gunther, tit → title).
// Bewusst erlaubt: Bikini, Po/Popo.
const STEMS = [
  // Nacktheit, Sexualität, Geschlechtsteile
  'nackt', 'nackig', 'sex', 'porn', 'erotik', 'busen', 'brüste', 'titten', 'nippel', 'unterwäsche',
  'penis', 'pimmel', 'schniedel', 'pipimann', 'pullermann', 'hoden', 'vagina', 'scheide', 'muschi', 'vulva', 'klitoris', 'sperma', 'genital',
  'nude', 'naked', 'nsfw', 'breast', 'boob', 'nipple', 'lingerie', 'vagina', 'testicle', 'orgasm',
  // Gewalt, Grusel, Drogen, verbotene Symbole
  'blut', 'töte', 'leiche', 'mord', 'waffe', 'pistole', 'gewehr', 'messer', 'bombe', 'krieg', 'horror', 'zombie', 'teufel', 'hakenkreuz', 'nazi', 'droge', 'alkohol', 'zigarette', 'gruselig',
  'blood', 'gore', 'corpse', 'murder', 'weapon', 'rifle', 'knife', 'bomb', 'devil', 'swastika', 'cigarette', 'scary', 'creepy',
];
const WORDS = ['tits', 'tit', 'dick', 'cock', 'pussy', 'kill', 'kills', 'killed', 'killing', 'gun', 'guns', 'war', 'wars', 'drug', 'drugs'];
const blockedWord = text => {
  const words = String(text).toLowerCase().split(/[^a-zäöüß0-9]+/).filter(Boolean);
  for (const w of words) {
    if (WORDS.includes(w)) return w;
    const b = STEMS.find(s => w.startsWith(s)); if (b) return b;
  }
  return null;
};

// Zweite Stufe: Sicherheitsmodell Llama Guard bewertet den (englischen) Prompt und erkennt auch Umschreibungen.
// Variable SAFETY_CHECK="off" schaltet es ab. Ist das Modell nicht erreichbar, geht es ohne weiter (Wortfilter gilt trotzdem).
const GUARD = '@cf/meta/llama-guard-3-8b';
async function guardCheck(env, text) {
  if (String(env.SAFETY_CHECK || '').toLowerCase() === 'off') return { safe: true, skipped: true };
  try {
    const r = await env.AI.run(GUARD, { messages: [{ role: 'user', content: `Draw a picture for a child: ${text}` }] });
    const out = r && r.response !== undefined ? r.response : r;
    if (out && typeof out === 'object' && 'safe' in out) return { safe: !!out.safe, categories: out.categories || [] };
    const s = String(out || '').trim().toLowerCase();
    if (s.startsWith('unsafe')) return { safe: false, categories: s.split(/\s+/).slice(1) };
    return { safe: true };
  } catch (e) { return { safe: true, error: String((e && e.message) || e).slice(0, 120) }; }
}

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

/* ---------- Übersetzung ----------
   'off'    = deutscher Text direkt ans Bildmodell
   'simple' = m2m100 (Wort für Wort, macht z. B. aus „Nilpferd“ „Nile horse“)
   'smart'  = Sprachmodell übersetzt genau
   'vivid'  = Sprachmodell übersetzt und schmückt zu einer Bildbeschreibung aus */
const trMode = v => v === true ? 'smart' : v === false || !v ? 'off' : ['off', 'simple', 'smart', 'vivid'].includes(v) ? v : 'smart';
const LLMS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct'];
const EXAMPLES = 'Nilpferd = hippopotamus, Marienkäfer = ladybug, Eichhörnchen = squirrel, Igel = hedgehog, Faultier = sloth, Schildkröte = turtle, Löwenzahn = dandelion, Nashorn = rhinoceros';
const SYSTEM = {
  smart: `You translate a German child's idea for a picture into English for an image generator. Translate precisely and use the correct English word for every animal, object and person (for example ${EXAMPLES}). Keep the meaning, add nothing, leave nothing out. If the text is already English, return it unchanged. Answer with the English text only: no quotes, no explanations, no notes.`,
  vivid: `You turn a German child's idea for a picture into a short English image prompt. First translate precisely, using the correct English word for every animal, object and person (for example ${EXAMPLES}). Then write ONE descriptive sentence of 20 to 35 words for an illustration. Always add two or three friendly details the child did not mention: how the main subject looks (size, shape, expression, pose, clothes or patterns), what exactly it does, and a simple background. The picture will be printed in black and white, so NEVER mention any colors yourself (no pink, green, golden, colorful, rainbow …); only keep a color if the child named it. Keep the main subject and every detail the child named. Stay cheerful and child-friendly. Answer with the sentence only: no quotes, no explanations.
Example: "ein Hund mit Hut" -> "A happy little dog with floppy ears wearing a tall striped top hat, sitting proudly on a meadow with a few daisies around it."`,
};
const clean = s => String(s || '').replace(/^\s*(english|translation|prompt)\s*:\s*/i, '').split('\n').map(l => l.trim()).filter(Boolean)[0]?.replace(/^["'„“]+|["'“”]+$/g, '').replace(/[.!]+$/, '').slice(0, 400) || '';
async function translate(env, text, mode) {
  if (mode === 'simple') {
    const r = await env.AI.run('@cf/meta/m2m100-1.2b', { text, source_lang: 'german', target_lang: 'english' });
    return { text: (r && r.translated_text) || '', via: 'm2m100' };
  }
  const models = [env.TRANSLATE_MODEL, ...LLMS].filter(Boolean);
  let last;
  for (const m of models) {
    try {
      const r = await env.AI.run(m, { messages: [{ role: 'system', content: SYSTEM[mode] || SYSTEM.smart }, { role: 'user', content: text }], max_tokens: 120, temperature: mode === 'vivid' ? 0.6 : 0.2 });
      const out = clean(typeof r === 'string' ? r : r && (r.response ?? r.result?.response ?? r.choices?.[0]?.message?.content));
      if (out) return { text: out, via: m.split('/').pop() };
    } catch (e) { last = e; }
  }
  // Notfall: Sprachmodelle nicht erreichbar → einfacher Übersetzer statt Abbruch
  try { const r = await env.AI.run('@cf/meta/m2m100-1.2b', { text, source_lang: 'german', target_lang: 'english' }); if (r && r.translated_text) return { text: r.translated_text, via: 'm2m100 (Notfall)' }; } catch (e) { last = e; }
  throw last || new Error('Übersetzung leer');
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
    const isGen = url.pathname === '/generate', isTr = url.pathname === '/translate';
    if (!(isGen || isTr) || req.method !== 'POST') return json({ error: 'not_found' }, 404, cors.headers);
    if (!env.AI) return json({ error: 'no_ai_binding' }, 500, cors.headers);

    let body;
    try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400, cors.headers); }
    const prompt = String(body.prompt || '').trim().slice(0, 400);
    const suffix = String(body.suffix || '').trim().slice(0, 600);
    if (!prompt) return json({ error: 'empty_prompt' }, 400, cors.headers);
    // Geprüft wird nur, was das Kind sagt/schreibt – die festen Ergänzungen enthalten bewusst Wörter wie „nothing scary“
    const hitWord = blockedWord(prompt);
    if (hitWord) return json({ error: 'blocked', word: hitWord }, 400, cors.headers);
    const mode = trMode(body.translate);

    // Nur übersetzen (Testseite: „Erst übersetzen“) – zählt nicht zum Tageslimit
    if (isTr) {
      const t0 = Date.now();
      try {
        const tr = await translate(env, prompt, mode === 'off' ? 'smart' : mode);
        const hit = tr.text && blockedWord(tr.text);
        if (hit) return json({ error: 'blocked', word: hit }, 400, cors.headers);
        return json({ translated: tr.text, via: tr.via, ms: Date.now() - t0 }, 200, cors.headers);
      } catch (e) { return json({ error: 'ai_failed', message: String((e && e.message) || e).slice(0, 300) }, 502, cors.headers); }
    }

    const lim = await checkLimit(env);
    if (!lim.ok) return json({ error: 'daily_limit', max: lim.max }, 429, cors.headers);

    const t0 = Date.now();
    let translated = null, via = null;
    try {
      const given = String(body.english || '').trim().slice(0, 400);
      if (given) { translated = given; via = 'von Hand'; }
      else if (mode !== 'off') { const tr = await translate(env, prompt, mode); translated = tr.text; via = tr.via; }
      const hitTr = translated && blockedWord(translated);
      if (hitTr) return json({ error: 'blocked', word: hitTr }, 400, cors.headers);
      // Zweite Stufe: Sicherheitsmodell (nur der Satz des Kindes bzw. seine Übersetzung, nicht die Ergänzungen)
      const guard = await guardCheck(env, translated || prompt);
      if (!guard.safe) return json({ error: 'blocked', word: '', reason: 'safety', categories: guard.categories }, 400, cors.headers);

      const modelKey = MODELS[body.model] ? body.model : DEFAULT_MODEL;
      // Bildmodelle gewichten den Anfang stärker: soll es schwarz-weiß werden, steht das auch ganz vorne
      const bw = /black and white|line art|coloring book/i.test(suffix);
      const full = (bw ? 'Black and white illustration: ' : '') + [translated || prompt, suffix].filter(Boolean).join(', ');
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
      return json({ image, prompt: full, translated, via, model: modelKey, ms: Date.now() - t0, dropped, today: lim.n || null }, 200, cors.headers);
    } catch (e) {
      return json({ error: 'ai_failed', message: String((e && e.message) || e).slice(0, 300) }, 502, cors.headers);
    }
  },
};
