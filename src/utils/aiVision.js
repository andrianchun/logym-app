import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase.js';
import { detectKeyProvider } from './aiAgent.js';
import { GEMINI_MODEL_CHAINS, callGeminiSmart, humanizeAiError } from './aiCore.js';

const extractJsonObject = (rawText) => {
    const cleaned = String(rawText || '{}').replace(/```json\n?/gi, '').replace(/```\n?/g, '').trim();
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    const candidate = start !== -1 && end > start ? cleaned.slice(start, end + 1) : cleaned;
    return JSON.parse(candidate);
};

// Shared API keys sekarang hidup di backend (functions/.env), bukan di bundle client.
// Alur: key pribadi user dipanggil langsung dari browser; tanpa key -> proxy Cloud Functions.

export async function extractBiometricsFromImage(base64Image, mimeType, userApiKeys = [], setKeyStatuses = null) {
    const keys = Array.isArray(userApiKeys) ? userApiKeys : [userApiKeys];
    
    const envKeys = [
        import.meta.env.VITE_GEMINI_API_KEY,
        import.meta.env.VITE_OPENAI_API_KEY,
        import.meta.env.VITE_ANTHROPIC_API_KEY
    ].filter(k => k && typeof k === 'string' && k.trim() !== '');

    const validKeys = [...keys, ...envKeys].map(k => (typeof k === 'string' ? k.trim() : '')).filter(Boolean);
    const googleKeys = validKeys.filter(k => detectKeyProvider(k) === 'google');
    const nonGoogleKeys = validKeys.filter(k => {
        const p = detectKeyProvider(k);
        return p === 'openai' || p === 'anthropic';
    });

    const prompt = `You are a highly advanced medical and fitness data extractor. Analyze the provided image, which may be a screenshot of a health app, a smart scale app, a smartwatch screen, or a medical document.
Extract all numerical biometric data and fitness metrics you can find.
Pay close attention to all available fields like Body Score, BMR, Visceral Fat, Body Water, Protein, Body Age, etc.
Format your response STRICTLY as a valid JSON object matching this schema. Use null if a field is completely missing or cannot be inferred.
Ensure numbers are extracted accurately (e.g., 56.6 instead of 566).
For sleep, use "Hh Mm" format (e.g., "7h 30m").

{
  "weight": number (kg),
  "height": number (cm),
  "bmi": number,
  "bodyFat": number (%),
  "muscleMass": number (kg),
  "musclePercent": number (%),
  "boneMass": number (kg),
  "visceralFat": number,
  "waterPercent": number (%),
  "proteinPercent": number (%),
  "bmr": number (kcal),
  "bodyAge": number,
  "bodyScore": number,
  "bellyCircumference": number (cm),
  "steps": number,
  "activeMinutes": number,
  "activityCalories": number,
  "sleep": string,
  "energyScore": number,
  "heartRate": number,
  "minHeartRate": number,
  "maxHeartRate": number,
  "weeklySessions": number,
  "weeklyDuration": number,
  "bloodPressure": string
}`;

    let lastError = null;

    if (googleKeys.length > 0) {
        try {
            const smartRes = await callGeminiSmart({
                keys: googleKeys,
                contents: [{
                    parts: [
                        { text: prompt },
                        { inline_data: { mime_type: mimeType || 'image/jpeg', data: base64Image } }
                    ]
                }],
                chain: GEMINI_MODEL_CHAINS.fast,
                responseMimeType: 'application/json',
                perAttemptTimeoutMs: 14000,
                totalBudgetMs: 38000,
            });
            return extractJsonObject(smartRes.text);
        } catch (err) {
            console.error('Vision primary failed:', err);
            lastError = err;
            if (setKeyStatuses && (err?.code === 'QUOTA_EXHAUSTED' || err?.code === 'AUTH_INVALID')) {
                const now = Date.now();
                setKeyStatuses(prev => {
                    const next = { ...prev };
                    for (const k of googleKeys) next[k] = now;
                    return next;
                });
            }
        }
    }

    for (let i = 0; i < nonGoogleKeys.length; i++) {
        const key = nonGoogleKeys[i];
        const aiProvider = detectKeyProvider(key);

        try {
            let res = null;
            let rawText = '';

            if (aiProvider === 'openai') {
                const payload = {
                    model: 'gpt-4o-mini',
                    messages: [
                        {
                            role: 'user',
                            content: [
                                { type: 'text', text: prompt },
                                { type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64Image}` } }
                            ]
                        }
                    ],
                    response_format: { type: 'json_object' }
                };
                res = await fetch('https://api.openai.com/v1/chat/completions', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
                    body: JSON.stringify(payload),
                    signal: AbortSignal.timeout(25000),
                });
            } else if (aiProvider === 'anthropic') {
                const payload = {
                    model: 'claude-haiku-4-5',
                    max_tokens: 1024,
                    messages: [
                        {
                            role: 'user',
                            content: [
                                { type: 'image', source: { type: 'base64', media_type: mimeType, data: base64Image } },
                                { type: 'text', text: prompt }
                            ]
                        }
                    ]
                };
                res = await fetch('https://api.anthropic.com/v1/messages', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
                    body: JSON.stringify(payload),
                    signal: AbortSignal.timeout(25000),
                });
            }

            if (!res || !res.ok) {
                if (res && !rawText) rawText = await res.text();
                const statusStr = res ? ` (${res.status})` : '';
                throw new Error(`API Error${statusStr}: ${rawText.substring(0, 80)}`);
            }

            const data = await res.json();
            let extractedText = '';
            if (aiProvider === 'openai') extractedText = data.choices?.[0]?.message?.content || '{}';
            else if (aiProvider === 'anthropic') extractedText = data.content?.[0]?.text || '{}';

            return extractJsonObject(extractedText);
        } catch (err) {
            console.error(`Vision fallback key error (${i + 1}/${nonGoogleKeys.length}):`, err);
            lastError = err;
            const errMsg = err?.message || '';
            const statusMatch = errMsg.match(/\((\d{3})\)/);
            const statusCode = statusMatch ? parseInt(statusMatch[1], 10) : null;
            const isFallbackable =
                err instanceof SyntaxError ||
                err?.name === 'TimeoutError' ||
                err?.name === 'AbortError' ||
                (statusCode !== null && (statusCode === 401 || statusCode === 403 || statusCode === 404 || statusCode === 429 || statusCode >= 500)) ||
                errMsg.includes('Failed to fetch');

            if (isFallbackable && setKeyStatuses) {
                setKeyStatuses(prev => ({ ...prev, [key]: Date.now() }));
            }

            if (!isFallbackable) {
                throw new Error(humanizeAiError(err, { context: 'photo' }));
            }
        }
    }

    // Tanpa key pribadi, atau semua key pribadi gagal: pakai backend proxy (shared keys di server)
    try {
        const call = httpsCallable(functions, 'logymAiVision', { timeout: 45000 });
        const res = await call({
            imageBase64: base64Image,
            mimeType: mimeType || 'image/jpeg',
            prompt
        });
        const extractedText = res.data?.text || '{}';
        return extractJsonObject(extractedText);
    } catch (backendErr) {
        console.error('Vision backend proxy error:', backendErr);
        throw new Error(humanizeAiError(backendErr || lastError, { context: 'photo' }));
    }
}
