const { setGlobalOptions } = require('firebase-functions/v2');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { GEMINI_MODEL_CHAINS, callGeminiSmart, humanizeAiError } = require('./aiCore.cjs');

setGlobalOptions({ maxInstances: 10 });
admin.initializeApp();
const db = admin.firestore();

const REGION = 'asia-southeast2'; // Jakarta
const DAILY_LIMIT = 100; // panggilan per user per hari
const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SERVER_DOMAIN_GUARD = '[SERVER POLICY: You are Coach Logy in the LOGYM fitness app. Strictly answer ONLY gym, strength training, exercise form, recovery, biometrics, sports nutrition, and LOGYM app questions. Politely decline unrelated topics such as politics, coding, general homework, finance, legal, or adult/romantic content.]';

function measureContentChars(val, depth = 0) {
    if (depth > 6 || val === null || val === undefined) return 0;
    if (typeof val === 'string') return val.length;
    if (Array.isArray(val)) return val.reduce((sum, item) => sum + measureContentChars(item, depth + 1), 0);
    if (typeof val === 'object') return Object.values(val).reduce((sum, v) => sum + measureContentChars(v, depth + 1), 0);
    return String(val).length;
}

// Keys dibaca dari functions/.env (tidak pernah sampai ke browser)
const getSharedKeys = () =>
    (process.env.AI_SHARED_KEYS || '').split(',').map(k => k.trim()).filter(Boolean);

const detectKeyProvider = (key) => {
    const k = (key || '').trim();
    if (k.startsWith('sk-ant')) return 'anthropic';
    if (k.startsWith('sk-')) return 'openai';
    if (k.startsWith('AIza')) return 'google';
    if (k.startsWith('AQ.')) return 'google';
    return null;
};

const OPENAI_MODELS = ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo'];
const ANTHROPIC_MODELS = ['claude-opus-4-5', 'claude-sonnet-4-5', 'claude-haiku-4-5'];

async function checkRateLimit(uid) {
    const today = new Date().toISOString().split('T')[0];
    const ref = db.collection('logym__aiUsage').doc(uid);
    await db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const data = snap.exists ? snap.data() : {};
        const count = data.date === today ? (data.count || 0) : 0;
        if (count >= DAILY_LIMIT) {
            throw new HttpsError('resource-exhausted',
                'Batas penggunaan harian sudah tercapai. Silakan coba lagi besok atau gunakan kunci pribadi di Pengaturan.');
        }
        tx.set(ref, { date: today, count: count + 1 });
    });
}

// ---------- Provider callers (server-side: tanpa masalah CORS) ----------

async function callOpenAI(key, model, messages) {
    const m = OPENAI_MODELS.includes(model) ? model : 'gpt-4o-mini';
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
        body: JSON.stringify({ model: m, messages }),
        signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Upstream OpenAI Error (${res.status}): ${errText.substring(0, 150)}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
}

async function callAnthropic(key, model, systemPrompt, messages) {
    const m = ANTHROPIC_MODELS.includes(model) ? model : 'claude-sonnet-4-5';
    const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({ model: m, max_tokens: 4096, system: systemPrompt, messages }),
        signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Upstream Anthropic Error (${res.status}): ${errText.substring(0, 150)}`);
    }
    const data = await res.json();
    return data.content?.find(b => b.type === 'text')?.text || '';
}

function toHttpsError(err, context) {
    const code = err?.code;
    const httpsCode = code === 'QUOTA_EXHAUSTED'
        ? 'resource-exhausted'
        : code === 'TIMEOUT'
            ? 'deadline-exceeded'
            : code === 'AUTH_INVALID'
                ? 'failed-precondition'
                : 'unavailable';
    return new HttpsError(httpsCode, humanizeAiError(err, { context }));
}

// ---------- Endpoints ----------

exports.logymAiChat = onCall({ region: REGION, cors: true, timeoutSeconds: 60, memory: '256MiB' }, async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Silakan masuk terlebih dahulu.');

    const { messages, provider = 'google', model = '' } = req.data || {};
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > 60) {
        throw new HttpsError('invalid-argument', 'messages harus berupa array (1-60 pesan).');
    }
    const totalChars = messages.reduce((n, m) => n + measureContentChars(m?.content), 0);
    if (totalChars > 200000) throw new HttpsError('invalid-argument', 'Pesan terlalu panjang.');

    const allSharedKeys = getSharedKeys();
    const googleKeys = allSharedKeys.filter(k => detectKeyProvider(k) === 'google');
    const otherKeys = allSharedKeys.filter(k => {
        const p = detectKeyProvider(k);
        return p === 'openai' || p === 'anthropic';
    });

    if (googleKeys.length === 0 && otherKeys.length === 0) {
        throw new HttpsError('failed-precondition', 'Layanan belum memiliki kunci akses di server. Gunakan kunci pribadi di Pengaturan.');
    }

    await checkRateLimit(req.auth.uid);

    const clientSystemPrompt = messages.find(m => m.role === 'system')?.content || '';
    const guardedSystemPrompt = clientSystemPrompt
        ? `${SERVER_DOMAIN_GUARD}\n\n${clientSystemPrompt}`
        : SERVER_DOMAIN_GUARD;
    const nonSystem = messages.filter(m => m.role !== 'system');
    const history = nonSystem.map(m => {
        if (Array.isArray(m.content)) {
            return { role: m.role === 'user' ? 'user' : 'model', parts: m.content };
        }
        return {
            role: m.role === 'user' ? 'user' : 'model',
            parts: [{ text: m.content }]
        };
    });

    let lastError = null;

    if (provider === 'google' && googleKeys.length > 0) {
        try {
            const result = await callGeminiSmart({
                keys: googleKeys,
                contents: history,
                systemInstruction: guardedSystemPrompt,
                chain: GEMINI_MODEL_CHAINS.chat,
                perAttemptTimeoutMs: 14000,
                totalBudgetMs: 38000,
            });
            return { text: result.text };
        } catch (err) {
            console.error('logymAiChat primary failed:', err.message);
            lastError = err;
        }
    }

    const fallbackKeys = provider !== 'google'
        ? [
            ...otherKeys.filter(k => detectKeyProvider(k) === provider),
            ...otherKeys.filter(k => detectKeyProvider(k) !== provider),
          ]
        : otherKeys;

    for (const key of fallbackKeys) {
        const keyProvider = detectKeyProvider(key);
        try {
            if (keyProvider === 'openai') {
                const oaMessages = [
                    { role: 'system', content: guardedSystemPrompt },
                    ...nonSystem.map(m => ({
                        role: m.role === 'user' ? 'user' : 'assistant',
                        content: m.content
                    }))
                ];
                return { text: await callOpenAI(key, model, oaMessages) };
            }
            if (keyProvider === 'anthropic') {
                const antMessages = nonSystem.map(m => ({
                    role: m.role === 'user' ? 'user' : 'assistant',
                    content: m.content
                }));
                return { text: await callAnthropic(key, model, guardedSystemPrompt, antMessages) };
            }
        } catch (err) {
            console.error('logymAiChat fallback key failed:', err.message);
            lastError = err;
        }
    }

    throw toHttpsError(lastError, 'text');
});

exports.logymAiVision = onCall({ region: REGION, cors: true, timeoutSeconds: 60, memory: '512MiB' }, async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Silakan masuk terlebih dahulu.');

    const { imageBase64, mimeType = 'image/jpeg', prompt, provider = 'google', model = '' } = req.data || {};
    if (!imageBase64 || typeof imageBase64 !== 'string') {
        throw new HttpsError('invalid-argument', 'imageBase64 wajib diisi.');
    }
    if (typeof prompt !== 'string' || prompt.trim().length === 0 || prompt.length > 4000) {
        throw new HttpsError('invalid-argument', 'prompt wajib diisi (maks 4000 karakter).');
    }
    if (!ALLOWED_IMAGE_MIME.has(mimeType)) {
        throw new HttpsError('invalid-argument', 'Format gambar harus JPEG, PNG, atau WebP.');
    }
    if (imageBase64.length > 8 * 1024 * 1024) throw new HttpsError('invalid-argument', 'Gambar terlalu besar (maks ~6MB).');

    const allSharedKeys = getSharedKeys();
    const googleKeys = allSharedKeys.filter(k => detectKeyProvider(k) === 'google');
    const otherKeys = allSharedKeys.filter(k => {
        const p = detectKeyProvider(k);
        return p === 'openai' || p === 'anthropic';
    });

    if (googleKeys.length === 0 && otherKeys.length === 0) {
        throw new HttpsError('failed-precondition', 'Layanan pemindai belum memiliki kunci akses di server.');
    }

    await checkRateLimit(req.auth.uid);

    let lastError = null;

    if (provider === 'google' && googleKeys.length > 0) {
        try {
            const result = await callGeminiSmart({
                keys: googleKeys,
                contents: [{
                    parts: [
                        { text: prompt },
                        { inline_data: { mime_type: mimeType || 'image/jpeg', data: imageBase64 } }
                    ]
                }],
                chain: GEMINI_MODEL_CHAINS.fast,
                responseMimeType: 'application/json',
                perAttemptTimeoutMs: 14000,
                totalBudgetMs: 38000,
            });
            return { text: result.text };
        } catch (err) {
            console.error('logymAiVision primary failed:', err.message);
            lastError = err;
        }
    }

    const fallbackKeys = provider !== 'google'
        ? [
            ...otherKeys.filter(k => detectKeyProvider(k) === provider),
            ...otherKeys.filter(k => detectKeyProvider(k) !== provider),
          ]
        : otherKeys;

    for (const key of fallbackKeys) {
        const keyProvider = detectKeyProvider(key);
        try {
            let rawText = '';
            if (keyProvider === 'openai') {
                rawText = await callOpenAI(key, model, [{
                    role: 'user',
                    content: [
                        { type: 'text', text: prompt },
                        { type: 'image_url', image_url: { url: `data:${mimeType};base64,${imageBase64}` } }
                    ]
                }]);
            } else if (keyProvider === 'anthropic') {
                rawText = await callAnthropic(key, model, '', [{
                    role: 'user',
                    content: [
                        { type: 'image', source: { type: 'base64', media_type: mimeType, data: imageBase64 } },
                        { type: 'text', text: prompt }
                    ]
                }]);
            } else {
                continue;
            }
            return { text: rawText };
        } catch (err) {
            console.error('logymAiVision fallback key failed:', err.message);
            lastError = err;
        }
    }

    throw toHttpsError(lastError, 'photo');
});

// Jembatan identitas Lomeal → Logym (bridgeLomealAuth) DIHAPUS — Lomeal & Logym sekarang
// satu project Firebase (hexa-life) = satu identitas Auth bareng, gak perlu jembatan lagi.

// force deploy env vars
