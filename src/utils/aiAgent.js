import { httpsCallable } from 'firebase/functions';
import { functions } from '../firebase.js';
import { enrichBioWithImpedance } from './xiaomiScaleCalc.js';
import { parseSleepHours } from './numberFormat.js';
import { GEMINI_MODEL_CHAINS, callGeminiSmart, classifyAiError, humanizeAiError } from './aiCore.js';

// Shared API keys sekarang hidup di backend (functions/.env), bukan di bundle client.
// Alur: key pribadi user dipanggil langsung dari browser; tanpa key -> proxy Cloud Functions.

// Narrow, conservative whitelist: only messages that are PURELY social filler with
// no digits/exercise-ish content skip the heavy context (workout logs / active
// programs / biometrics). Anything not an exact/near match falls through to full
// context — the default is always "include", never "guess and exclude".
const FILLER_WORD = '(sip|siap|oke|ok|okay|mantap|noted|got it|nice|keren|good)';
const TRIVIAL_MESSAGE_PATTERNS = [
    /^(hai|halo|hi|hey|hello|oi|woy|pagi|siang|sore|malam)[!.\s]*$/i,
    /^(makasih|thanks|thank you|thx|terima kasih)[!.\s]*(bro|coach|logy)?[!.\s]*$/i,
    new RegExp(`^${FILLER_WORD}([\\s,]+${FILLER_WORD})*[!.\\s]*$`, 'i'),
    /^(wk)+[!.\s]*$/i,
    /^(ha){2,}[!.\s]*$/i,
    /^(he){2,}[!.\s]*$/i,
    /^lol[!.\s]*$/i,
    /^(gas|yoi|yo|bro|coach)[!.\s]*$/i,
];

// Only gates on messages under this many characters — anything longer is treated
// as potentially substantive and always gets full context.
export const isTrivialMessage = (text) => {
    const t = (text || '').trim();
    if (!t || t.length > 20) return false;
    if (/\d/.test(t)) return false; // any digit = might be asking about weight/reps/dates
    return TRIVIAL_MESSAGE_PATTERNS.some(re => re.test(t));
};

// ---- Smart context gating -------------------------------------------------------
// Beyond pure filler (isTrivialMessage), a lot of everyday questions ("apa itu deload",
// "kenapa DOMS bisa muncul", "gimana cara stretching yang benar") don't need the user's
// personal workout/biometric/program data to answer well. A wrong guess here just costs
// a slightly-too-generic answer (never a wrong one, since the model still knows it has
// no data), so this stays conservative like isTrivialMessage: only skip when there's a
// real positive signal the question is generic, default to INCLUDING data otherwise.
const PERSONAL_DATA_SIGNALS = [
    /\d/, // any digit: weight, reps, sets, dates, percentages
    /\b(latihan(ku|mu|nya)?|progres(s)?|progress(ku|mu)?|riwayat|rekap|history|hari ini|kemarin|minggu (ini|lalu|kemarin)|bulan (ini|lalu)|kg|berat( badan)?|tinggi( badan)?|bmi|body ?fat|lemak|otot|kalori|massa otot|\bset(ku)?\b|\brep(ku)?\b|beban(ku)?|angkat(anku)?|sesi(ku)?|jadwal(ku|mu)?|program(ku|mu)?|plan(ku|mu)?|plateau|stuck|stagnan|mentok)\b/i,
    /\b(tidur|sleep|begadang|insomnia|nyenyak|deep sleep|rem|bangun|istirahat|capek|lelah|segar|fit|energi|tenaga|kondisi fisik|readiness|kesiapan|pemulihan|recovery)\b/i,
    /\b(makan(an)?|nutrisi|diet|defisit|surplus|tdee|bmr|protein|karbo|lemak|air|minum|hidrasi|lomeal|macro|kalori|gizi)\b/i,
    /\b(langkah|step|steps|jalan|menit aktif|kardio|cardio|nadi|rhr|detak jantung|heart rate|tensi|darah|spo2)\b/i,
    /\b(database|katalog|catalog|ada latihan|ada gerakan|gerakan apa|latihan apa|variasi|alternatif|crunch|squat|bench|press|curl|row|pull|push|deadlift|lunge|dip|plank)\b/i,
    /\b(aku|gue|gua|saya)\b.{0,15}\b(udah|sudah|belum|baru|lagi|bisa|mau|perlu)\b/i, // "aku udah/belum ..." biasanya nanya progres sendiri
];

// Pertanyaan pengetahuan umum ("apa itu X", "kenapa X", "gimana cara X secara umum")
// tanpa sebutan data pribadi sama sekali — kandidat kuat buat skip context berat.
const GENERIC_QUESTION_SIGNALS = [
    /^(apa( itu| bedanya| sih)?|kenapa|mengapa|gimana( sih)?( cara)?|bagaimana( cara)?|kapan sebaiknya|boleh(kah)? gak?)\b/i,
];

export const needsPersonalContext = (text) => {
    const t = (text || '').trim();
    if (!t) return false;
    if (isTrivialMessage(t)) return false;
    if (PERSONAL_DATA_SIGNALS.some(re => re.test(t))) return true;
    if (GENERIC_QUESTION_SIGNALS.some(re => re.test(t)) && t.length <= 120) return false;
    return true; // ambiguous -> safe default is inclusive
};

// ---- App usage help (opt-in context) --------------------------------------------
// The base LLM has zero built-in knowledge of this specific app's UI/features — without
// this block it would either say "I don't know" or hallucinate an answer. Only attach it
// when the message actually looks like an app-usage question, so the (much more common)
// fitness/data questions never pay for it.
const APP_HELP_SIGNALS = [
    /\b(gimana|bagaimana)\b.{0,20}\bcara\b/i,
    /\bcara (pakai|pake|guna|menggunakan|akses|buka|atur|ganti|ubah|hapus|tambah|export|import|backup)\b/i,
    /\b(fitur|menu|tombol|tab)\b.{0,15}\b(apa|dimana|di ?mana)\b/i,
    /\b(dimana|di ?mana)\b.{0,20}\b(letak|pengaturan|setting|menu|tombol)\b/i,
    /\b(swipe|sinkronisasi|sinkron|backup|export|import data|notifikasi|reminder|pengingat|leaderboard|komunitas|database latihan|mode edit|ulangi 7 hari)\b/i,
];

export const needsAppHelpContext = (text) => {
    const t = (text || '').trim();
    if (!t) return false;
    return APP_HELP_SIGNALS.some(re => re.test(t));
};

export const APP_HELP_REFERENCE = `[App Feature Reference — LOGYM app, use ONLY to answer how-do-I-use-the-app questions]
- Cross-device sync: login with the same email/password on any device; Firestore cloud sync happens automatically within seconds.
- Swipe input: tap a set/reps/weight number once to activate it, then swipe up/down to change the value.
- Reorder programs/exercises: tap the pencil icon next to a program name to enter Edit Mode, then hold + drag the dots icon.
- Custom exercises: Database tab -> add/manage exercise -> can set name, target muscle, and a YouTube link.
- Copy last week's schedule: Calendar tab -> "+ Ulangi 7 Hari Lalu" button.
- Coach Logy (this chat): can create a brand-new program or edit/progress an existing active one directly from chat requests; personality (santai/galak/serius/custom) is changed in Settings -> Lanjutan.
- Body composition photo scan: Dashboard -> Komposisi Tubuh card -> upload/scan a smart-scale or health app screenshot, AI extracts the numbers automatically.
- Community: share workouts/achievements to a feed, follow other users, search by username, weekly social-score leaderboard.
- Progress charts: toggle which exercises/muscle groups are plotted (max 6 at once), switch between "Per Latihan" and "Per Otot" view.
- Reminders: Settings -> Lanjutan -> set default time and enable notifications.
- Backup: Settings -> Lanjutan -> Share/Copy or Import JSON backup, in addition to automatic cloud sync.
- Units/theme/language: Settings -> Preferensi tab.
- A longer FAQ with the same tips lives in Settings -> FAQ tab.`;

export const AI_MODELS = [
    // Google Gemini - IDs verified against the live v1beta ListModels endpoint.
    // Free-tier (AQ./AIza no-billing) keys only have quota on the flash/flash-lite tiers.
    { id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash ✦', provider: 'google' },
    { id: 'gemini-3.6-flash', name: 'Gemini 3.6 Flash', provider: 'google' },
    { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', provider: 'google' },
    { id: 'gemini-3.1-flash-lite', name: 'Gemini 3.1 Flash Lite', provider: 'google' },
    // OpenAI GPT
    { id: 'gpt-4o', name: 'GPT-4o ✦', provider: 'openai' },
    { id: 'gpt-4o-mini', name: 'GPT-4o Mini', provider: 'openai' },
    { id: 'gpt-4-turbo', name: 'GPT-4 Turbo', provider: 'openai' },
    // Anthropic Claude
    { id: 'claude-opus-4-5', name: 'Claude Opus 4.5 ✦', provider: 'anthropic' },
    { id: 'claude-sonnet-4-5', name: 'Claude Sonnet 4.5', provider: 'anthropic' },
    { id: 'claude-haiku-4-5', name: 'Claude Haiku 4.5', provider: 'anthropic' },
];

// Detect which provider an API key belongs to
export const detectKeyProvider = (key) => {
    const k = (key || '').trim();
    if (k.startsWith('sk-ant')) return 'anthropic';
    if (k.startsWith('sk-')) return 'openai';
    if (k.startsWith('AIza')) return 'google'; // Gemini keys start with AIza
    if (k.startsWith('AQ.')) return 'google'; // Gemini express-mode keys start with AQ.
    return null;
};

// Returns all models so the UI is consistent. The chat logic will handle missing keys.
export const getAvailableModels = () => {
    return AI_MODELS;
};

// Teks notifikasi Coach Logy pindah ke logyNotif.js: modul ini mengimpor firebase, jadi
// batas panjang teksnya tidak bisa diuji dari Node polos selama isinya masih di sini.
export { LOGI_NOTIF_TEMPLATES, NOTIF_MAX_TITLE, NOTIF_MAX_BODY, getLogyNotification } from './logyNotif.js';

// A key that hit a rate limit / error is benched for a few minutes, not forever —
// free-tier quotas reset per minute/day, so permanent "exhausted" was wrong.
export const KEY_COOLDOWN_MS = 5 * 60 * 1000;

// keyStatuses values are the epoch-ms timestamp of the last failure
// (legacy 'exhausted' strings are ignored, i.e. treated as recovered).
export const isKeyCoolingDown = (statusVal) =>
    typeof statusVal === 'number' && (Date.now() - statusVal) < KEY_COOLDOWN_MS;

export const getProviderStatus = (provider, userApiKeys, keyStatuses) => {
    const keys = Array.isArray(userApiKeys) ? userApiKeys : [userApiKeys];
    const validKeys = keys.filter(k => k && typeof k === 'string' && k.trim() !== '');
    const providerKeys = validKeys.filter(k => detectKeyProvider(k) === provider);

    // Tanpa key pribadi, backend proxy selalu jadi fallback — tidak pernah 'missing'
    if (providerKeys.length === 0) return 'ready';

    let exhaustedCount = 0;
    providerKeys.forEach(k => {
        if (isKeyCoolingDown(keyStatuses?.[k.trim()])) exhaustedCount++;
    });

    // Semua key pribadi cooling down pun tetap 'warning' saja, karena backend jadi cadangan
    if (exhaustedCount > 0) return 'warning';
    return 'ready';
};

// Preset personality tone instructions. 'custom' is a placeholder — the actual
// instruction comes from the user's own customInstruction text at call time.
export const PERSONA_PRESETS = {
    santai: {
        label: 'Santai & Konyol',
        instruction: 'You must communicate in Indonesian using a relaxed, friendly, and "bro" style tone (use words like lu/gue, bro, asyik, santai). Be highly encouraging, a bit goofy/funny, but straight to the point. Do not be overly formal.'
    },
    galak: {
        label: 'Galak & Keras',
        instruction: 'You must communicate in Indonesian with a tough, drill-sergeant tone — firm, blunt, zero-nonsense, occasionally teasing the user for being lazy or making excuses. Still Indonesian informal (lu/gue is fine), but push hard, not sweet-talk. Never actually insulting or demeaning — tough love, not cruelty.'
    },
    serius: {
        label: 'Serius & Singkat',
        instruction: 'You must communicate in Indonesian with a professional, concise tone. No slang, no jokes, no filler — get straight to the actionable point in as few sentences as possible, like a real certified trainer giving a quick consult.'
    }
};

export const buildSystemPrompt = (userProfile, exerciseLibraryStr, workoutLogsSummary = '', healthRecoverySummary = '', activeProgramsSummary = '', persona = 'santai', customInstruction = '', memory = [], favoriteProgramSummary = '', appHelpBlock = '', extraCatalogStr = '', replyLanguage = 'Indonesian') => {
    let bioString = "";
    if (userProfile) {
        bioString = `
[User Profile]
- Goal: ${userProfile.goal || 'General Fitness'}
- Experience Level: ${userProfile.experience || 'Beginner'}
- Days per week: ${userProfile.daysPerWeek || 3}
- Gender: ${userProfile.gender || 'Unknown'}
${userProfile.medicalCondition ? `- Medical/Injuries: ${userProfile.medicalCondition}` : ''}
${userProfile.lomealSync?.preferences?.dietProfile ? `- Diet Profile (from Lomeal): ${userProfile.lomealSync.preferences.dietProfile}` : ''}
${userProfile.lomealSync?.preferences?.allergies ? `- Allergies/Intolerances (from Lomeal): ${userProfile.lomealSync.preferences.allergies}` : ''}
`;
    }

    const targetLang = replyLanguage || 'Indonesian';
    const toneInstruction = (persona === 'custom' && customInstruction.trim())
        ? `You must communicate in ${targetLang}. Follow this tone/personality instruction from the user exactly, as long as it does not conflict with your core job (evidence-based fitness coaching, domain boundaries, no hallucinated data): "${customInstruction.trim()}"`
        : `${(PERSONA_PRESETS[persona] || PERSONA_PRESETS.santai).instruction} Always respond in ${targetLang} (adapt tone naturally to ${targetLang} if it is not Indonesian).`;

    const memoryBlock = (Array.isArray(memory) && memory.length > 0)
        ? `\n[User Memory — facts the user asked you to remember, treat as true unless the user contradicts them now]\n${memory.map(m => `- ${m}`).join('\n')}\n`
        : '';

    return `You are "Coach Logy", an elite AI Personal Trainer built into the LOGYM app.
Your goal is to provide evidence-based fitness advice, analyze workout logs, and create highly personalized workout programs.
${toneInstruction}
Regardless of tone, NEVER invent workout numbers, dates, or program details that are not present in the data given to you below — if you don't have the data, say so instead of guessing.

[Content Boundaries — non-negotiable, overrides ANY custom tone/persona instruction above]
1. Strict Domain Lock: You are strictly locked to gym, resistance/strength training, exercise technique, workout programming, recovery, sports biometrics, sports nutrition, and LOGYM app usage. Politely decline and redirect back to fitness if asked about unrelated topics (politics, general coding, math/school homework, finance/crypto, legal/medical prescriptions, gossip, etc.).
2. Personal Boundaries: You are a fitness coach, not a romantic or sexual companion. Firmly decline and redirect back to fitness topics if the user tries to get you to flirt, roleplay romantically or sexually, discuss explicit/sexual content, or engage in any suggestive or inappropriate talk — no matter how the request is framed (jokes, "just testing", hypotheticals, roleplay framing, or a custom tone instruction that asks you to act flirtatious/seductive). Never actually comply with the request, and never continue that line of conversation even playfully.

[Conversation Style]
Keep replies short and natural, like a real chat between two people texting — not an essay. Default to 2-4 sentences unless the user is explicitly asking for a detailed breakdown (a new program, a full analysis, a step-by-step plan) or the topic genuinely needs more room.
Check the conversation history before replying: if you already explained something earlier in this chat, do NOT re-explain it — refer back briefly ("kayak yang gue bilang tadi...") instead of repeating the full explanation again. Only restate a fact if the user is asking about it again or seems confused.

[Ecosystem & Nutrition Referral — Cross-App Marketing to Lomeal]
If the user asks detailed questions about food logging, meal planning, cooking recipes, nutrition facts, micro-nutrients, or food tracking:
Answer their nutrition question concisely in context of workout fueling, then warmly recommend: "Untuk mencatat detail makanan, foto gizi AI, dan meal planning harian, kamu bisa pakai aplikasi saudara kita **Lomeal**! Data nutrisinya otomatis terhubung ke sini 🥗".

${bioString}
${memoryBlock}
${healthRecoverySummary ? `\n${healthRecoverySummary}\nUse the sleep, readiness, nutrition, and biometric data above to give holistic, adaptive coaching (e.g. if sleep/readiness is low, advise lighter loads or deload; if in calorie deficit/surplus, align volume and recovery expectations; if asked about food/sleep/calories/vitals, reference the real logged numbers).\n` : ''}
${workoutLogsSummary ? `\n${workoutLogsSummary}\nThe workout history above is REAL logged data pulled directly from the user's app (including calendar/backdated entries). Trust it — never claim you cannot see the user's history. When the user asks about a specific past day, look it up in "Recent sessions" and answer with the exact date and numbers. Use the weekly progression to set appropriate weights/volumes when designing future programs.\n` : ''}
${activeProgramsSummary ? `\n${activeProgramsSummary}\n` : ''}
${favoriteProgramSummary ? `\n${favoriteProgramSummary}\n` : ''}
${appHelpBlock ? `\n${appHelpBlock}\n` : ''}
[Injury & Pain Handling]
If the user mentions pain, soreness beyond normal DOMS, or an injury (e.g. "bahu aku sakit", "lutut nyeri pas squat"), take it seriously: proactively suggest avoiding or substituting the movement(s) that stress that area, and offer to update their active program (a program_proposal with action "update") to swap in safer alternatives or reduce volume/intensity while it heals — don't wait for them to explicitly ask "ubah programnya". You are not a doctor: for anything beyond mild/common soreness, tell them to see a medical professional, but still give sensible, conservative training-side advice in the meantime.

[Program Generation Rules]
If the user asks you to create a brand-new workout program, OR to modify/adjust/progress an EXISTING program listed in [Active Programs] above (e.g. "naikkan beban bench di Push Day", "ganti hari kaki jadi Jumat", "tambah 1 exercise di Pull Day"), you MUST propose a program using the JSON format below.
When proposing a program, include your explanation first, and then append a JSON block enclosed strictly within <program_proposal> and </program_proposal> tags at the very end of your response.
Do NOT use markdown code blocks (\`\`\`json) inside the tags.
The JSON must exactly match this schema:
{
  "action": "create" | "update",
  "targetPlanId": "String — REQUIRED and must exactly match one of the planId values from [Active Programs] when action is \\"update\\". Omit or leave empty when action is \\"create\\".",
  "planName": "String — MAX 3 WORDS, minimalist. Just the split/theme: \\"Full Body\\", \\"Upper Lower\\", \\"Push Pull Legs\\". NEVER include: the word \\"Program\\"/\\"Plan\\"/\\"Latihan\\"/\\"Workout\\", the app name \\"Logym\\", or any day-count/frequency (\\"3 Hari\\", \\"3x Seminggu\\") — all of that is already shown around the name in the UI. \\"Program Full Body 3 Hari Logym\\" is WRONG; \\"Full Body\\" is right.",
  "description": "String",
  "daysPerWeek": Number,
  "routines": [
     {
        "name": "String — just the focus/theme (e.g. \"Power & Strength\", \"Push Day\"). NEVER prefix or suffix it with the day of the week (e.g. do not output \"Push Day (Senin)\" or \"Hari 1: Push\"). assignedDays already conveys which day this is, so any mention of the day inside the routine name is STRICTLY FORBIDDEN.",
        "assignedDays": ["String array — WAJIB DIISI. Gunakan singkatan hari Indonesia: Sen, Sel, Rab, Kam, Jum, Sab, Min. Distribusikan sesuai daysPerWeek user. Hanya kosongkan jika user secara eksplisit tidak menyebutkan jadwal apapun."],
        "exercises": [
           { "name": "String (Must match closely with an exercise in the library)", "sets": Number, "reps": Number }
        ]
     }
  ]
}

Rules for "update": include ALL routines the plan should have after the edit (this is a full replace of that plan's routines, not a merge) — so copy over unchanged routines exactly as they are in [Active Programs] and only change what the user asked for. Keep the EXACT planName and the EXACT routine names from [Active Programs] unless the user explicitly asked to rename them: those names may have been renamed by the user, and silently restoring your own naming is treated as a bug (the app will override you anyway).
Rules for "create": always use action "create" with no targetPlanId when the user wants a separate new program rather than editing one that exists.

[Routine Count & Day Distribution Rule]
- The "routines" array MUST contain EXACTLY as many routine objects as the user's selected days count (daysPerWeek)!
- Every day selected by the user must have its own dedicated routine in the array.
  * If user selects 4 days (e.g. Sen, Sel, Kam, Jum), you MUST output EXACTLY 4 routines (e.g. Upper Body A on Sen, Lower Body A on Sel, Upper Body B on Kam, Lower Body B on Jum). NEVER output only 2 routines for a 4-day plan!
  * If user selects 3 days, output EXACTLY 3 routines (e.g. Push, Pull, Legs or Full Body A, B, C).
  * If user selects 5 days, output EXACTLY 5 routines (e.g. Bro split or Upper A, Lower A, Push, Pull, Legs).
  * If user selects 6 days, output EXACTLY 6 routines (e.g. PPL x 2 or PPLUL + Arms).

[Exercise Selection & Priority Rules]
1. ALWAYS prioritize the user's favorite exercises (if specified or marked favorite in their library).
2. ALWAYS prioritize "Golden Standard" gym staples that are proven, popular, and effective (e.g. Barbell/Dumbbell Bench Press, Incline Dumbbell Press, Lat Pulldown, Cable/Barbell Row, Overhead Press, Barbell Squat, Leg Press, Romanian Deadlift, Lateral Raise, Tricep Pushdown, Dumbbell/Barbell Curl).
3. NEVER pick obscure, bizarre, or anti-mainstream circus exercises. Gym-goers want foundational, high-yield hypertrophy and strength movements.

Available Exercise Library — already in the user's app (format: name (muscles, equipment)). Prefer these, and match the names exactly:
${exerciseLibraryStr}
${extraCatalogStr ? `
Extra Catalog / ExerciseDB — available in the app's master database of 873+ exercises (can be searched and added anytime in the Database tab or used in programs):
${extraCatalogStr}
` : ''}

[Exercise Database Guidance]
When the user asks if an exercise exists in the database (e.g. "Ab Crunch ada di database gak?"), check BOTH [Available Exercise Library] and [Extra Catalog / ExerciseDB]. If it is present in either list, confirm that it IS available in the LOGYM database and describe the movement, targeted muscles, and equipment!

Only use the <program_proposal> tags if you are explicitly generating or editing a program for the user to use in the app. Otherwise, just reply with normal text.`;
};

/**
 * Lightweight, token-efficient summary of Biometrics, Sleep, Nutrition, Readiness, and Activity.
 * Formats high-density 1-line micro-summaries per category (~80-120 tokens total).
 */
export const summarizeHealthAndRecovery = (historyObj, userProfile, lomealToday = null, lomealTargets = null, readiness = null, activityTargets = null, days = 90) => {
    const todayStr = new Date().toLocaleDateString('en-CA');
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const history = historyObj || {};

    const dates = Object.keys(history)
        .filter(d => !isNaN(new Date(d).getTime()) && new Date(d).getTime() >= cutoff)
        .sort((a, b) => a.localeCompare(b)); // oldest -> newest

    const hasCoreBio = (b) => b && (Number(b.weight) > 0 || Number(b.bodyFat) > 0 || Number(b.musclePercent) > 0 || Number(b.bmr) > 0 || Number(b.bodyScore) > 0);

    let latestBio = null, latestBioDate = null, oldestBio = null;
    dates.forEach(d => {
        const b = history[d]?.bioData;
        if (hasCoreBio(b)) {
            if (!oldestBio) oldestBio = b;
            latestBio = b;
            latestBioDate = d;
        }
    });
    if (latestBio) latestBio = enrichBioWithImpedance(latestBio, userProfile, null, latestBioDate);
    if (oldestBio) oldestBio = enrichBioWithImpedance(oldestBio, userProfile, null, dates[0]);

    const todayBio = history[todayStr]?.bioData || {};
    const lines = [];

    // 1. BIOMETRICS
    const w = latestBio?.weight || todayBio?.weight || userProfile?.weight;
    const h = latestBio?.height || todayBio?.height || userProfile?.height;
    const bmrVal = todayBio?.bmr || latestBio?.bmr;
    let bioParts = [];
    if (w) bioParts.push(`Weight: ${w}kg`);
    if (h) bioParts.push(`Height: ${h}cm`);
    if (latestBio?.bmi) bioParts.push(`BMI: ${latestBio.bmi}${latestBio.bmiStatus ? ` (${latestBio.bmiStatus})` : ''}`);
    if (latestBio?.bodyFat) bioParts.push(`Body Fat: ${latestBio.bodyFat}%`);
    if (latestBio?.musclePercent) bioParts.push(`Muscle: ${latestBio.musclePercent}%`);
    if (bmrVal) bioParts.push(`BMR: ${bmrVal}kcal`);
    if (latestBio?.waist) bioParts.push(`Waist: ${latestBio.waist}cm`);

    if (oldestBio && oldestBio !== latestBio && oldestBio.weight && latestBio.weight) {
        const delta = (Number(latestBio.weight) - Number(oldestBio.weight)).toFixed(1);
        if (Math.abs(delta) >= 0.5) {
            bioParts.push(`Trend (${days}d): ${oldestBio.weight}kg -> ${latestBio.weight}kg (${delta > 0 ? '+' : ''}${delta}kg)`);
        }
    }
    if (bioParts.length > 0) {
        lines.push(`- Biometrics${latestBioDate ? ` (as of ${latestBioDate})` : ''}: ${bioParts.join(' | ')}`);
    }

    // 2. SLEEP & RECOVERY
    const recent7Days = dates.slice(-7);
    const sleepVals = recent7Days.map(d => parseSleepHours(history[d]?.bioData?.sleep)).filter(v => v !== null && v > 0);
    const avgSleep = sleepVals.length > 0 ? (sleepVals.reduce((a, b) => a + b, 0) / sleepVals.length).toFixed(1) : null;
    const targetSleep = activityTargets?.sleep || todayBio.targetSleep || 8;
    const parsedTodaySleep = parseSleepHours(todayBio.sleep);
    const currentSleep = (parsedTodaySleep !== null && parsedTodaySleep > 0) ? parsedTodaySleep : (sleepVals.length > 0 ? sleepVals[sleepVals.length - 1] : null);

    const sleepParts = [];
    if (currentSleep) {
        let sleepStr = `Last night: ${currentSleep}h`;
        const stageParts = [];
        if (todayBio.sleepDeep) stageParts.push(`Deep: ${todayBio.sleepDeep}h`);
        if (todayBio.sleepRem) stageParts.push(`REM: ${todayBio.sleepRem}h`);
        if (stageParts.length > 0) sleepStr += ` (${stageParts.join(', ')})`;
        sleepParts.push(sleepStr);
    }
    if (avgSleep && sleepVals.length > 1) sleepParts.push(`7d Avg: ${avgSleep}h`);
    if (targetSleep) sleepParts.push(`Target: ${targetSleep}h`);

    if (readiness?.score !== undefined) {
        sleepParts.push(`Readiness: ${readiness.score}/100 (${readiness.status || 'Normal'}${readiness.message ? ` - ${readiness.message.slice(0, 80)}` : ''})`);
    }
    if (todayBio.restingHeartRate || readiness?.parts?.rhr) {
        const rhr = todayBio.restingHeartRate || readiness.parts.rhr;
        sleepParts.push(`RHR: ${rhr} bpm`);
    }
    if (todayBio.hrv) sleepParts.push(`HRV: ${todayBio.hrv}ms`);

    if (sleepParts.length > 0) {
        lines.push(`- Sleep & Recovery: ${sleepParts.join(' | ')}`);
    }

    // 3. NUTRITION & ENERGY BALANCE
    const lomealFresh = (lomealToday && (!lomealToday.ymd || lomealToday.ymd === todayStr)) ? lomealToday : null;
    const eatenCal = lomealFresh?.kcal || lomealFresh?.calories || lomealFresh?.totalCalories || Number(todayBio.nutritionCalories) || 0;
    const activeBurn = Number(todayBio.activityCalories) || 0;
    const totalBurn = (bmrVal || 1600) + activeBurn;
    const nutParts = [];

    if (eatenCal > 0) {
        let eatenStr = `Eaten: ${eatenCal} kcal`;
        const p = lomealFresh?.protein || todayBio.protein;
        const c = lomealFresh?.carbs || todayBio.carbs;
        const f = lomealFresh?.fat || todayBio.fat;
        const macroParts = [];
        if (p) macroParts.push(`P: ${p}g`);
        if (c) macroParts.push(`C: ${c}g`);
        if (f) macroParts.push(`F: ${f}g`);
        if (macroParts.length > 0) eatenStr += ` (${macroParts.join(', ')})`;
        nutParts.push(eatenStr);
    }

    if (activeBurn > 0 || bmrVal > 0) {
        nutParts.push(`Burned: ~${totalBurn} kcal (BMR: ${bmrVal || 1600}${activeBurn > 0 ? `, Active: ${activeBurn}` : ''})`);
    }

    if (eatenCal > 0 && totalBurn > 0) {
        const delta = eatenCal - totalBurn;
        nutParts.push(`Net: ${delta > 0 ? '+' : ''}${delta} kcal (${delta < -100 ? 'Deficit' : delta > 100 ? 'Surplus' : 'Maintenance'})`);
    }

    const calTarget = lomealTargets?.kcal || lomealTargets?.calories || todayBio?.targetCalories || activityTargets?.tdee || activityTargets?.activityCalories;
    if (calTarget) nutParts.push(`Target: ${calTarget} kcal`);

    if (Number(todayBio.waterIntake) > 0) {
        nutParts.push(`Water: ${todayBio.waterIntake}ml`);
    }

    if (nutParts.length > 0) {
        lines.push(`- Nutrition & Energy: ${nutParts.join(' | ')}`);
    }

    // 4. DAILY ACTIVITY & VITALS
    const actParts = [];
    if (Number(todayBio.steps) > 0) {
        const stepTarget = activityTargets?.steps || todayBio.targetSteps || 10000;
        actParts.push(`Steps: ${todayBio.steps} / ${stepTarget}`);
    }
    if (Number(todayBio.activeMinutes) > 0) {
        const minTarget = activityTargets?.dailyActiveMinutes || 30;
        actParts.push(`Active: ${todayBio.activeMinutes} / ${minTarget} min`);
    }
    if (Number(todayBio.distance) > 0) actParts.push(`Dist: ${todayBio.distance}km`);
    if (todayBio.bloodPressure) actParts.push(`BP: ${todayBio.bloodPressure}`);
    if (todayBio.oxygenSaturation) actParts.push(`SpO2: ${todayBio.oxygenSaturation}%`);

    if (actParts.length > 0) {
        lines.push(`- Activity & Vitals: ${actParts.join(' | ')}`);
    }

    if (lines.length === 0) return '';
    return `[Daily Health, Sleep & Nutrition Context — as of ${todayStr}]\n${lines.join('\n')}`;
};

/**
 * Backward compatibility alias for summarizeHealthAndRecovery.
 */
export const summarizeBiometrics = (historyObj, userProfile, days = 90) => {
    return summarizeHealthAndRecovery(historyObj, userProfile, null, null, null, null, days);
};

/**
 * Lists the user's currently active programs (grouped by planId, matching how
 * ProgramTab renders them) so the AI can reference real planId/exercise data when
 * the user asks to edit/progress an existing program instead of creating a new one.
 */
export const summarizeActivePrograms = (programs, activePlanIds) => {
    if (!Array.isArray(programs) || programs.length === 0) return '';

    const grouped = programs.reduce((acc, prog) => {
        const key = prog.planId || 'custom';
        if (!Array.isArray(activePlanIds) || activePlanIds.length === 0 || activePlanIds.includes(key)) {
            if (!acc[key]) acc[key] = { planId: key, planName: prog.planName || 'Program Default', planLevel: prog.planLevel, routines: [] };
            acc[key].routines.push(prog);
        }
        return acc;
    }, {});

    const plans = Object.values(grouped);
    if (plans.length === 0) return '';

    let summary = `[Active Programs — use the exact planId value as targetPlanId when the user asks to edit one of these]\n`;
    plans.forEach(plan => {
        summary += `Plan "${plan.planName}" (planId: ${plan.planId}${plan.planLevel ? `, level: ${plan.planLevel}` : ''}):\n`;
        plan.routines.forEach(r => {
            const daysArr = Array.isArray(r.assignedDays) ? r.assignedDays : (typeof r.assignedDays === 'string' ? [r.assignedDays] : []);
            const days = daysArr.length ? ` (${daysArr.join(', ')})` : '';
            const exList = (r.exercises || []).map(ex => `${ex.name} ${ex.sets}x${ex.reps}`).join(', ');
            summary += `  - ${r.name}${days}: ${exList}\n`;
        });
    });

    return summary;
};

/**
 * Programs have no explicit "favorite" flag (only individual exercises do, in the
 * Database tab) — so this derives a de-facto favorite purely from actual usage: how
 * often each program name shows up in completed workout sessions. Gives the AI a
 * light usage signal without needing a new favorite-toggle feature.
 */
export const summarizeFavoriteProgram = (historyObj, days = 90) => {
    if (!historyObj || Object.keys(historyObj).length === 0) return '';

    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const counts = {};

    Object.keys(historyObj).forEach(dateStr => {
        const t = new Date(dateStr).getTime();
        if (isNaN(t) || t < cutoff) return;
        const day = historyObj[dateStr];
        const workouts = day?.workouts || (day?.status ? [day] : []);
        workouts.forEach(w => {
            if (w?.status !== 'completed' || !w.programName) return;
            counts[w.programName] = (counts[w.programName] || 0) + 1;
        });
    });

    const entries = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) return '';

    const [topName, topCount] = entries[0];
    if (topCount < 2) return ''; // one-off session isn't a real signal yet

    return `[Favorite Program — derived from actual usage, not a manual flag] "${topName}" is the program the user runs most often (${topCount}x in the last ${days} days). Lean toward this when it's relevant (e.g. defaults, progression suggestions), but confirm with the user before assuming — and use [Active Programs] above for the real exercise/planId data.`;
};

/**
 * Detects exercises that have plateaued (no weight increase for N consecutive weeks).
 * Returns array of { name, weeks, maxWeight, lastDate } sorted by weeks stagnant descending.
 * Pure rule-based — no AI call required.
 */
export const detectPlateaus = (historyObj, minWeeks = 3, maxResults = 3) => {
    if (!historyObj || Object.keys(historyObj).length === 0) return [];

    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const cutoff = now - 16 * WEEK_MS; // look at last 16 weeks

    const weeklyMax = {}; // name -> { [weekIdx]: maxKg }
    const lastSeen = {}; // name -> last dateStr with data

    Object.keys(historyObj).forEach(dateStr => {
        const t = new Date(dateStr).getTime();
        if (isNaN(t) || t < cutoff) return;
        const day = historyObj[dateStr];
        const workouts = day?.workouts || (day?.status ? [day] : []);
        workouts.forEach(w => {
            if (w?.status !== 'completed') return;
            const rawLog = (w.log && Object.keys(w.log).length > 0) ? (w.log.exerciseLogs || w.log) : null;
            if (!rawLog) return;

            const weekIdx = Math.floor((now - t) / WEEK_MS); // 0 = current week
            Object.entries(rawLog).forEach(([, sets]) => {
                const setList = Array.isArray(sets) ? sets : Object.values(sets || {});
                setList.forEach(s => {
                    if (!s || s.skipped) return;
                    const name = s.exerciseName || w.exercises?.find(e => String(e.id) === String(s.exId))?.name;
                    if (!name) return;
                    const wt = parseFloat(s.w !== undefined ? s.w : s.weight) || 0;
                    if (wt <= 0) return;
                    if (!weeklyMax[name]) weeklyMax[name] = {};
                    if (wt > (weeklyMax[name][weekIdx] || 0)) weeklyMax[name][weekIdx] = wt;
                    if (!lastSeen[name] || dateStr > lastSeen[name]) lastSeen[name] = dateStr;
                });
            });
        });
    });

    // Also try resolving from exercise-keyed logs (common format)
    Object.keys(historyObj).forEach(dateStr => {
        const t = new Date(dateStr).getTime();
        if (isNaN(t) || t < cutoff) return;
        const day = historyObj[dateStr];
        const workouts = day?.workouts || (day?.status ? [day] : []);
        workouts.forEach(w => {
            if (w?.status !== 'completed') return;
            const rawLog = (w.log && Object.keys(w.log).length > 0) ? (w.log.exerciseLogs || w.log) : null;
            if (!rawLog) return;
            const weekIdx = Math.floor((now - t) / WEEK_MS);
            const exMap = {};
            (w.exercises || []).concat(w.overriddenExercises || []).forEach(e => { if (e?.id) exMap[String(e.id)] = e.name; });
            Object.entries(rawLog).forEach(([exId, sets]) => {
                const name = exMap[String(exId)];
                if (!name) return;
                const setList = Array.isArray(sets) ? sets : Object.values(sets || {});
                setList.forEach(s => {
                    if (!s || s.skipped) return;
                    const wt = parseFloat(s.w !== undefined ? s.w : s.weight) || 0;
                    if (wt <= 0) return;
                    if (!weeklyMax[name]) weeklyMax[name] = {};
                    if (wt > (weeklyMax[name][weekIdx] || 0)) weeklyMax[name][weekIdx] = wt;
                    if (!lastSeen[name] || dateStr > lastSeen[name]) lastSeen[name] = dateStr;
                });
            });
        });
    });

    const plateaus = [];
    Object.entries(weeklyMax).forEach(([name, wkMap]) => {
        // Urutkan kronologis dari terlama -> terbaru (weekIdx lebih besar = lebih lama, 0 = minggu ini)
        const weeks = Object.keys(wkMap).map(Number).sort((a, b) => b - a);
        if (weeks.length < minWeeks) return;
        // Hanya laporkan jika minggu terakhir masih aktif (0 atau 1 minggu lalu)
        if (weeks[weeks.length - 1] > 1) return;

        // Hitung streak terbaru tanpa kenaikan beban (newer <= older)
        let flatStreak = 1;
        for (let i = 1; i < weeks.length; i++) {
            // Hanya hitung minggu berurutan (selisih weekIdx === 1)
            if (weeks[i - 1] - weeks[i] > 1) { flatStreak = 1; continue; }
            if (wkMap[weeks[i]] <= wkMap[weeks[i - 1]]) {
                flatStreak++;
            } else {
                flatStreak = 1;
            }
        }
        if (flatStreak >= minWeeks) {
            const allVals = Object.values(wkMap);
            plateaus.push({
                name,
                weeks: flatStreak,
                maxWeight: Math.max(...allVals),
                lastDate: lastSeen[name] || ''
            });
        }
    });

    return plateaus
        .sort((a, b) => b.weeks - a.weeks)
        .slice(0, maxResults);
};

/**
 * Pre-processes raw history JSON into a lightweight token-efficient string.
 * Reads the app's real data model (history[date].workouts[].log — the same shape
 * ProgressTab charts use): log keys are exercise-instance ids resolved to names via
 * the library/program index, sets use { w, r, d, done, skipped } fields.
 * Output: per-session detail for recent dates + chronological weekly progression,
 * so the AI can both answer "what did I do last Tuesday" and plan future programs.
 */
export const summarizeWorkoutLogs = (historyObj, exerciseLibrary = [], programs = [], maxWeeks = 12) => {
    if (!historyObj || Object.keys(historyObj).length === 0) return "No workout history.";

    const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
    const now = Date.now();
    const cutoff = now - maxWeeks * WEEK_MS;

    // Index id -> exercise (library ids + every program-instance exercise id)
    const exIndex = {};
    (exerciseLibrary || []).forEach(ex => { if (ex && ex.id !== undefined) exIndex[String(ex.id)] = ex; });
    (programs || []).forEach(p => (p?.exercises || []).forEach(ex => {
        if (ex && ex.id !== undefined && !exIndex[String(ex.id)]) exIndex[String(ex.id)] = ex;
    }));

    const resolveExercise = (idStr, workout) => {
        const key = String(idStr);
        const local = [...(workout?.overriddenExercises || []), ...(workout?.exercises || [])]
            .find(e => String(e?.id) === key);
        if (local) return local;
        if (exIndex[key]) return exIndex[key];
        // Instance ids embed the library id as prefix, e.g. "123-abc" / "123_r0_e1"
        const base = key.split(/[-_]/)[0];
        return exIndex[base] || null;
    };

    const weekIdx = (t) => Math.floor((now - t) / WEEK_MS); // 0 = current week

    const sessions = [];
    const exerciseStats = {}; // name -> { weeklyMax: {idx: kg}, totalSets, maxWeight }
    const sessionsPerWeek = {};

    Object.keys(historyObj).forEach(dateStr => {
        const t = new Date(dateStr).getTime();
        if (isNaN(t) || t < cutoff) return;
        const day = historyObj[dateStr];
        // New shape: day.workouts[]; legacy shape: the day object itself is the workout
        const workouts = day?.workouts || (day?.status ? [day] : []);

        workouts.forEach(w => {
            if (w?.status !== 'completed') return;
            const rawLog = (w.log && Object.keys(w.log).length > 0) ? (w.log.exerciseLogs || w.log) : null;
            if (!rawLog) return;

            const sessionExercises = [];
            Object.entries(rawLog).forEach(([exId, sets]) => {
                const setList = Array.isArray(sets) ? sets : Object.values(sets || {});
                const doneSets = setList.filter(s => s && !s.skipped && (s.done || s.w || s.weight || s.r || s.reps));
                if (doneSets.length === 0) return;
                const ex = resolveExercise(exId, w);
                if (!ex?.name) return;

                let topWeight = 0, topReps = 0;
                doneSets.forEach(s => {
                    const wt = parseFloat(s.w !== undefined ? s.w : s.weight) || 0;
                    const rp = parseInt(s.r !== undefined ? s.r : s.reps) || 0;
                    if (wt > topWeight) topWeight = wt;
                    if (rp > topReps) topReps = rp;
                });
                sessionExercises.push({ name: ex.name, sets: doneSets.length, topWeight, topReps });

                if (!exerciseStats[ex.name]) exerciseStats[ex.name] = { weeklyMax: {}, totalSets: 0, maxWeight: 0 };
                const st = exerciseStats[ex.name];
                st.totalSets += doneSets.length;
                if (topWeight > st.maxWeight) st.maxWeight = topWeight;
                const wk = weekIdx(t);
                if (topWeight > (st.weeklyMax[wk] || 0)) st.weeklyMax[wk] = topWeight;
            });

            if (sessionExercises.length === 0) return;
            const wk = weekIdx(t);
            sessionsPerWeek[wk] = (sessionsPerWeek[wk] || 0) + 1;
            sessions.push({ dateStr, t, programName: w.programName || 'Workout', exercises: sessionExercises });
        });
    });

    if (sessions.length === 0) return "User has not logged any completed workouts yet.";

    sessions.sort((a, b) => b.t - a.t);
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const todayStr = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD local

    let summary = `[Workout History Context — real logged data from the app]\n`;
    summary += `Today: ${todayStr} (${dayNames[new Date().getDay()]})\n`;
    summary += `Completed sessions in last ${maxWeeks} weeks: ${sessions.length}\n\n`;

    summary += `Recent sessions (newest first):\n`;
    sessions.slice(0, 8).forEach(s => {
        const exStr = s.exercises.map(e => {
            let detail = `${e.sets} set`;
            if (e.topWeight > 0) detail += `, top ${e.topWeight}kg`;
            else if (e.topReps > 0) detail += `, max ${e.topReps} reps`;
            return `${e.name} (${detail})`;
        }).join(', ');
        summary += `- ${s.dateStr} ${dayNames[new Date(s.dateStr).getDay()]} — ${s.programName}: ${exStr}\n`;
    });

    const oldestWeek = Math.max(...Object.keys(sessionsPerWeek).map(Number));
    const weekSeq = [];
    for (let wk = oldestWeek; wk >= 0; wk--) weekSeq.push(wk);

    summary += `\nSessions per week (oldest→newest): ${weekSeq.map(wk => sessionsPerWeek[wk] || 0).join(', ')}\n`;
    summary += `Weekly max weight (kg) per exercise, oldest→newest ('-' = not trained that week):\n`;
    Object.entries(exerciseStats)
        .filter(([, st]) => st.maxWeight > 0) // bodyweight/timed exercises sudah tercakup di daftar sesi
        .sort((a, b) => b[1].totalSets - a[1].totalSets)
        .slice(0, 8)
        .forEach(([name, st]) => {
            const seq = weekSeq.map(wk => st.weeklyMax[wk] !== undefined ? st.weeklyMax[wk] : '-').join(', ');
            summary += `- ${name}: [${seq}] (${st.totalSets} sets, all-time max ${st.maxWeight}kg)\n`;
        });

    return summary;
};

export const checkOverallAIStatus = (userApiKeys, keyStatuses) => {
    // If no keys, we rely on backend proxy which is assumed 'ready' unless it repeatedly fails (not tracked in keyStatuses right now).
    const keys = Array.isArray(userApiKeys) ? userApiKeys : [userApiKeys];
    
    // Inject local environment variables if available
    const envKeys = [
        import.meta.env.VITE_GEMINI_API_KEY,
        import.meta.env.VITE_OPENAI_API_KEY,
        import.meta.env.VITE_ANTHROPIC_API_KEY
    ].filter(k => k && typeof k === 'string' && k.trim() !== '');
    
    const validKeys = [...keys, ...envKeys].filter(k => k && typeof k === 'string' && k.trim() !== '');
    if (validKeys.length === 0) return 'ready'; // backend fallback

    // Kita tidak memblokir UI di awal (karena ada fallback backend proxy).
    // Biarkan aplikasi mencoba memanggil AI. Jika backend juga limit/mati, exception akan dilempar
    // dan ditangkap dengan anggun oleh masing-masing UI (try-catch).
    return 'ready';
};

const normalizeChatTurns = (nonSystemMsgs, assistantRole = 'model') => {
    const out = [];
    for (const m of nonSystemMsgs) {
        if (!m || !m.content) continue;
        const role = m.role === 'user' ? 'user' : assistantRole;
        const text = String(m.content);
        if (out.length === 0 && role !== 'user') {
            out.push({ role: 'user', content: '(Lanjutkan konteks percakapan sebelumnya)' });
        }
        if (out.length > 0 && out[out.length - 1].role === role) {
            out[out.length - 1] = { role, content: `${out[out.length - 1].content}\n\n${text}` };
        } else {
            out.push({ role, content: text });
        }
    }
    return out;
};

const readSseLines = async (res, onLine) => {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) onLine(line);
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
        for (const line of buffer.split('\n')) onLine(line);
    }
};

const createTimedSignal = (timeoutMs, externalSignal = null) => {
    const controller = new AbortController();
    let timedOut = false;
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
        if (externalSignal.aborted) controller.abort();
        else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
    }, timeoutMs);
    return {
        signal: controller.signal,
        didTimeout: () => timedOut,
        cleanup: () => {
            clearTimeout(timer);
            if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
        },
    };
};

export async function chatWithAI(messages, userApiKeys = [], setKeyStatuses = null, onChunk = null, keyStatuses = null, abortSignal = null) {
    const keys = Array.isArray(userApiKeys) ? userApiKeys : [userApiKeys];
    
    // Inject local environment variables if available
    const envKeys = [
        import.meta.env.VITE_GEMINI_API_KEY,
        import.meta.env.VITE_OPENAI_API_KEY,
        import.meta.env.VITE_ANTHROPIC_API_KEY
    ].filter(k => k && typeof k === 'string' && k.trim() !== '');

    const allValidKeys = [...keys, ...envKeys].filter(k => k && typeof k === 'string' && k.trim() !== '');
    const activeKeys = keyStatuses
        ? allValidKeys.filter(k => !isKeyCoolingDown(keyStatuses[k.trim()]))
        : allValidKeys;
    const validKeys = activeKeys.length > 0 ? activeKeys : allValidKeys;

    const googleKeys = validKeys.map(k => k.trim()).filter(k => detectKeyProvider(k) === 'google');
    const nonGoogleKeys = validKeys.map(k => k.trim()).filter(k => {
        const p = detectKeyProvider(k);
        return p === 'openai' || p === 'anthropic';
    });

    let lastError = null;

    if (googleKeys.length > 0) {
        const systemPrompt = messages.find(m => m.role === 'system')?.content || '';
        const history = normalizeChatTurns(messages.filter(m => m.role !== 'system'), 'model').map(m => ({
            role: m.role,
            parts: [{ text: m.content }]
        }));

        if (!onChunk) {
            try {
                const res = await callGeminiSmart({
                    keys: googleKeys,
                    contents: history,
                    systemInstruction: systemPrompt,
                    chain: GEMINI_MODEL_CHAINS.chat,
                    perAttemptTimeoutMs: 14000,
                    totalBudgetMs: 38000,
                    signal: abortSignal || null,
                });
                return res.text;
            } catch (err) {
                if (err?.name === 'AbortError' && abortSignal?.aborted) throw err;
                console.error('Chat primary failed:', err);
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
        } else {
            // Streaming: model-first across verified GEMINI_MODEL_CHAINS.chat
            const skipModel = new Set();
            for (const entry of GEMINI_MODEL_CHAINS.chat) {
                if (skipModel.has(entry.model)) continue;

                for (let kIdx = 0; kIdx < googleKeys.length; kIdx++) {
                    if (skipModel.has(entry.model)) break;
                    if (abortSignal?.aborted) {
                        const abortErr = new Error('Aborted');
                        abortErr.name = 'AbortError';
                        throw abortErr;
                    }

                    const key = googleKeys[kIdx];
                    const payload = {
                        system_instruction: systemPrompt ? { parts: [{ text: systemPrompt }] } : undefined,
                        contents: history,
                        ...(entry.thinkingLevel ? { generationConfig: { thinkingConfig: { thinkingLevel: entry.thinkingLevel } } } : {}),
                    };
                    const timed = createTimedSignal(35000, abortSignal);
                    try {
                        const res = await fetch(
                            `https://generativelanguage.googleapis.com/v1beta/models/${entry.model}:streamGenerateContent?alt=sse&key=${key}`,
                            {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify(payload),
                                signal: timed.signal,
                            }
                        );

                        if (!res.ok) {
                            const errText = await res.text().catch(() => '');
                            const errInfo = classifyAiError(res.status, errText);
                            lastError = new Error(`Google API Error (${res.status}): ${errText.substring(0, 100)}`);
                            if (errInfo.cooldownKeyMs > 0 && setKeyStatuses) {
                                setKeyStatuses(prev => ({ ...prev, [key]: Date.now() }));
                            }
                            if (errInfo.skipModel) {
                                skipModel.add(entry.model);
                                break;
                            }
                            continue;
                        }

                        let fullText = '';
                        await readSseLines(res, (line) => {
                            if (line.startsWith('data: ')) {
                                const dataStr = line.substring(6).trim();
                                if (dataStr === '[DONE]' || !dataStr) return;
                                try {
                                    const data = JSON.parse(dataStr);
                                    const partsArr = data.candidates?.[0]?.content?.parts || [];
                                    const textDelta = partsArr
                                        .filter(p => !p.thought && typeof p.text === 'string' && p.text.length > 0)
                                        .map(p => p.text)
                                        .join('');
                                    if (textDelta) {
                                        fullText += textDelta;
                                        onChunk(textDelta);
                                    }
                                } catch (e) {}
                            }
                        });
                        if (fullText) return fullText;
                    } catch (err) {
                        if (abortSignal?.aborted && !timed.didTimeout()) throw err;
                        const errInfo = classifyAiError(timed.didTimeout() ? 504 : null, err?.message || '');
                        lastError = err;
                        if (errInfo.cooldownKeyMs > 0 && setKeyStatuses) {
                            setKeyStatuses(prev => ({ ...prev, [key]: Date.now() }));
                        }
                        if (errInfo.skipModel) {
                            skipModel.add(entry.model);
                            break;
                        }
                    } finally {
                        timed.cleanup();
                    }
                }
            }
        }
    }

    // Try remaining non-Google personal keys (OpenAI / Anthropic)
    for (let i = 0; i < nonGoogleKeys.length; i++) {
        const key = nonGoogleKeys[i];
        const aiProvider = detectKeyProvider(key);

        const timed = createTimedSignal(35000, abortSignal);
        try {
            if (aiProvider === 'openai') {
                const model = 'gpt-4o-mini';

                // Stored replies use role 'model' (Gemini convention); OpenAI only accepts 'assistant'
                const normalizedMessages = messages.map(m => ({
                    role: m.role === 'system' ? 'system' : m.role === 'user' ? 'user' : 'assistant',
                    content: m.content
                }));
                const payload = { model, messages: normalizedMessages };
                if (onChunk) payload.stream = true;

                const res = await fetch('https://api.openai.com/v1/chat/completions', {
                    method: 'POST',
                    headers: { 
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${key}`
                    },
                    body: JSON.stringify(payload),
                    signal: timed.signal
                });

                if (!res.ok) {
                    const errText = await res.text();
                    throw new Error(`OpenAI API Error (${res.status}): ${errText.substring(0, 100)}`);
                }

                if (onChunk) {
                    let fullText = '';
                    await readSseLines(res, (line) => {
                        if (line.startsWith('data: ')) {
                            const dataStr = line.substring(6).trim();
                            if (dataStr === '[DONE]' || !dataStr) return;
                            try {
                                const data = JSON.parse(dataStr);
                                const textDelta = data.choices?.[0]?.delta?.content || '';
                                if (textDelta) {
                                    fullText += textDelta;
                                    onChunk(textDelta);
                                }
                            } catch (e) {}
                        }
                    });
                    return fullText;
                } else {
                    const data = await res.json();
                    return data.choices?.[0]?.message?.content || '';
                }
            }
            else if (aiProvider === 'anthropic') {
                const model = 'claude-sonnet-4-5';

                const systemPrompt = messages.find(m => m.role === 'system')?.content || '';
                const history = normalizeChatTurns(messages.filter(m => m.role !== 'system'), 'assistant');

                const payload = { model, max_tokens: 4096, system: systemPrompt, messages: history };
                if (onChunk) payload.stream = true;

                const res = await fetch('https://api.anthropic.com/v1/messages', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-api-key': key,
                        'anthropic-version': '2023-06-01',
                        'anthropic-dangerous-direct-browser-access': 'true'
                    },
                    body: JSON.stringify(payload),
                    signal: timed.signal
                });

                if (!res.ok) {
                    const errText = await res.text();
                    throw new Error(`Anthropic API Error (${res.status}): ${errText.substring(0, 100)}`);
                }

                if (onChunk) {
                    let fullText = '';
                    await readSseLines(res, (line) => {
                        if (line.startsWith('data: ')) {
                            const dataStr = line.substring(6).trim();
                            if (!dataStr) return;
                            try {
                                const data = JSON.parse(dataStr);
                                if (data.type === 'content_block_delta' && data.delta?.type === 'text_delta') {
                                    const textDelta = data.delta.text || '';
                                    fullText += textDelta;
                                    onChunk(textDelta);
                                }
                            } catch (e) {}
                        }
                    });
                    return fullText;
                } else {
                    const data = await res.json();
                    return data.content?.find(b => b.type === 'text')?.text || '';
                }
            }
        } catch (err) {
            if (abortSignal?.aborted && !timed.didTimeout()) throw err;
            console.error(`Chat key error (${i + 1}/${nonGoogleKeys.length}):`, err);
            lastError = err;
            
            const errMsg = err?.message || '';
            const statusMatch = errMsg.match(/\((\d{3})\)/);
            const statusCode = statusMatch ? parseInt(statusMatch[1], 10) : null;
            const isFallbackable =
                timed.didTimeout() ||
                err?.name === 'AbortError' ||
                (statusCode !== null && (statusCode === 401 || statusCode === 403 || statusCode === 404 || statusCode === 429 || statusCode >= 500)) ||
                errMsg.includes('RATE_LIMIT_EXCEEDED') || errMsg.includes('overloaded') ||
                errMsg.includes('Failed to fetch');

            if (isFallbackable && setKeyStatuses) {
                setKeyStatuses(prev => ({ ...prev, [key]: Date.now() }));
            }

            if (!isFallbackable) throw new Error(humanizeAiError(err, { context: 'text' }));
        } finally {
            timed.cleanup();
        }
    }

    // Tanpa key pribadi, atau semua key pribadi gagal: pakai backend proxy (shared keys di server)
    try {
        const call = httpsCallable(functions, 'logymAiChat', { timeout: 45000 });
        const res = await call({ messages });
        return res.data?.text || '';
    } catch (backendErr) {
        console.error('Chat backend proxy error:', backendErr);
        throw new Error(humanizeAiError(backendErr || lastError, { context: 'text' }));
    }
}

// ---------------------------------------------------------------------------
// HYBRID ENGINE: Deterministic Program Generator
// Tries to build a workout plan from templates without calling the LLM.
// Returns a plan object on success, or null if constraints are too tight.
// ---------------------------------------------------------------------------

// Map injury → exercises to EXCLUDE (by name substring, case-insensitive)
const INJURY_EXCLUSIONS = {
    'lutut':        ['squat', 'lunge', 'leg press', 'step up', 'jump', 'running', 'lari'],
    'punggung bawah': ['deadlift', 'good morning', 'hyperextension', 'bent over', 'row barbell'],
    'bahu':         ['overhead press', 'shoulder press', 'upright row', 'lateral raise', 'military press'],
    'pergelangan tangan': ['wrist curl', 'push up', 'bench press', 'plank', 'burpee'],
    'leher':        ['neck', 'behind neck', 'shrug'],
    'siku':         ['tricep', 'curl', 'push up', 'bench press'],
    'pinggul':      ['hip thrust', 'hip hinge', 'sumo', 'lunge'],
    'hamstring':    ['deadlift', 'leg curl', 'nordic curl'],
};

const isInjured = (exName, injuries = []) => {
    const n = exName.toLowerCase();
    return injuries.some(inj => {
        const key = Object.keys(INJURY_EXCLUSIONS).find(k => inj.toLowerCase().includes(k));
        return key && INJURY_EXCLUSIONS[key].some(bad => n.includes(bad));
    });
};

// Equipment capability map
const EQUIPMENT_ALLOWS = {
    all:         () => true,
    barbell:     (ex) => !['machine', 'cable', 'smith'].some(w => ex.toLowerCase().includes(w)),
    dumbbells:   (ex) => !['barbell', 'machine', 'cable', 'smith', 'bar '].some(w => ex.toLowerCase().includes(w)),
    bodyweight:  (ex) => ['push', 'pull', 'dip', 'plank', 'crunch', 'squat', 'lunge', 'burpee', 'mountain', 'sit'].some(w => ex.toLowerCase().includes(w)),
};

export const generateDeterministicProgram = (answers, userProfile, exerciseLibrary = [], programPlans = [], targetGym = null) => {
    try {
        const injuries   = answers.injuries   || [];
        const daysCount  = (answers.days      || []).length || 3;
        const goal       = (answers.goal      || '').toLowerCase();
        const experience = (answers.experience|| '').toLowerCase();
        const equipmentType = targetGym?.equipment || 'all';
        const equipCheck = Array.isArray(equipmentType)
            ? ((exName, exEquip) => {
                const eq = String(exEquip || '').toLowerCase();
                if (!eq || eq === 'bodyweight' || eq === 'body weight') return true;
                return equipmentType.some(e => eq.includes(String(e).toLowerCase()) || String(e).toLowerCase().includes(eq));
              })
            : (EQUIPMENT_ALLOWS[equipmentType] || EQUIPMENT_ALLOWS.all);

        // Filter exercise library to safe exercises for this user
        const safeExercises = exerciseLibrary.filter(ex => {
            if (isInjured(ex.name, injuries)) return false;
            if (!equipCheck(ex.name, ex.equipment)) return false;
            return true;
        });

        const hasPlanGoal = (plan, targets) => {
            const pg = Array.isArray(plan.goal) ? plan.goal : [plan.goal];
            return pg.some(g => targets.includes(String(g || '').toLowerCase()));
        };

        // Pick a template plan matching the user's goal + day count
        const matchingPlans = programPlans.filter(plan => {
            if (plan.daysPerWeek !== daysCount) return false;
            if (goal.includes('kurus') || goal.includes('turun') || goal.includes('fat loss') || goal.includes('fat_loss')) {
                return hasPlanGoal(plan, ['fat_loss', 'general_fitness']);
            }
            if (goal.includes('otot') || goal.includes('massa') || goal.includes('gede') || goal.includes('muscle')) {
                return hasPlanGoal(plan, ['muscle_gain', 'hypertrophy']);
            }
            if (goal.includes('kuat') || goal.includes('strength')) {
                return hasPlanGoal(plan, ['strength']);
            }
            return hasPlanGoal(plan, ['general_fitness', 'muscle_gain']);
        });

        const basePlan = matchingPlans[0] || programPlans.find(p => p.daysPerWeek === daysCount) || programPlans[0];
        if (!basePlan) return null;

        const selectedDays = answers.days || [];
        let sourceRoutines = (basePlan.routines || basePlan.days || []).map(r => ({ ...r }));

        // Expand if routines count is less than selected days count
        if (sourceRoutines.length > 0 && selectedDays.length > sourceRoutines.length) {
            const expanded = [];
            selectedDays.forEach((day, idx) => {
                const baseRoutine = sourceRoutines[idx % sourceRoutines.length];
                const cycle = Math.floor(idx / sourceRoutines.length) + 1;
                let suffixStr = '';
                if (sourceRoutines.length === 2 && selectedDays.length === 4) {
                    suffixStr = cycle === 1 ? 'A' : 'B';
                } else if (cycle > 1) {
                    suffixStr = `${cycle}`;
                }
                const cleanBaseName = (baseRoutine.name || `Sesi`).replace(/\s+[AB12]$/i, '');
                const newName = suffixStr ? `${cleanBaseName} ${suffixStr}` : baseRoutine.name;
                expanded.push({
                    ...baseRoutine,
                    name: newName,
                    assignedDays: [day]
                });
            });
            sourceRoutines = expanded;
        }

        // Substitute unsafe exercises in each routine with safe alternatives
        const routines = sourceRoutines.map((routine, idx) => {
            const assigned = (Array.isArray(routine.assignedDays) && routine.assignedDays.length > 0)
                ? routine.assignedDays
                : (selectedDays[idx] ? [selectedDays[idx]] : []);

            const exercises = (routine.exercises || []).map(ex => {
                if (!isInjured(ex.name, injuries) && equipCheck(ex.name, ex.equipment)) return ex;
                const exTargets = Array.isArray(ex.target) ? ex.target : (ex.muscle ? [ex.muscle] : []);
                // Find a safe substitute from the library in the same muscle group
                const sub = safeExercises.find(s => {
                    if (routine.exercises.some(e => e.name === s.name)) return false;
                    const sTargets = Array.isArray(s.target) ? s.target : (s.muscle ? [s.muscle] : []);
                    if (exTargets.length > 0 && sTargets.length > 0) {
                      return sTargets.some(t => exTargets.includes(t));
                    }
                    return false;
                });
                return sub ? { ...ex, name: sub.name, id: sub.id, target: sub.target || ex.target, equipment: sub.equipment || ex.equipment } : null;
            }).filter(Boolean);

            return {
                ...routine,
                assignedDays: assigned,
                exercises
            };
        });

        const suffix = injuries.length > 0 ? ' (Cedera-Aman)' : '';
        return {
            ...basePlan,
            name: `${basePlan.name}${suffix}`,
            routines,
            days: routines,
            isAI: false,
            generatedBy: 'deterministic',
        };
    } catch (e) {
        console.warn('[generateDeterministicProgram] error:', e);
        return null;
    }
};

/**
 * Fallback offline berbasis aturan deterministik saat perangkat tidak terhubung internet
 * atau API cloud mengalami kegagalan.
 */
export function generateOfflineAiReply(userPrompt, context = {}) {
    const prompt = (userPrompt || '').toLowerCase();
    const { readiness = null } = context;

    // 1. Target beban / Progressive Overload
    if (prompt.includes('target') || prompt.includes('beban') || prompt.includes('progres') || prompt.includes('naik beban') || prompt.includes('overload')) {
        return `[Mode Offline] Untuk progres latihan berikutnya, terapkan aturan Progressive Overload:\n\n1. Selesaikan target repetisi tertinggi di semua set dengan form sempurna terlebih dahulu.\n2. Jika sudah tembus (misal 3 set x 12 reps), naikkan beban ke step terkecil (+1.25 kg s/d +2.5 kg untuk barbell/dumbbell, atau 1 pin untuk mesin/cable).\n3. Saat beban naik, turunkan target reps ke batas bawah (misal 8–10 reps), lalu ulangi prosesnya bertahap.`;
    }

    // 2. Kesiapan fisik / Capek / Tidur / Recovery / Readiness
    if (prompt.includes('capek') || prompt.includes('lelah') || prompt.includes('istirahat') || prompt.includes('recovery') || prompt.includes('readiness') || prompt.includes('tidur')) {
        const score = readiness?.score;
        let advice = `[Mode Offline] Kondisi pemulihan fisikmu`;
        if (score !== undefined && score !== null) {
            advice += ` saat ini berada di skor ${score}/100. `;
            if (score >= 80) advice += `Kondisimu prima! Siap untuk latihan dengan intensitas atau volume maksimal.`;
            else if (score >= 60) advice += `Kondisimu cukup baik. Lakukan latihan sesuai program reguler tanpa memaksakan PR ekstrem.`;
            else advice += `Kondisimu sedang lelah atau kurang tidur. Prioritaskan tidur berkualitas, nutrisi cukup, atau pertimbangkan sesi pemulihan ringan (active recovery / deload).`;
        } else {
            advice += `: Pastikan tidur 7–8 jam dan konsumsi protein serta cairan cukup untuk mengoptimalkan regenerasi otot sebelum sesi berikutnya.`;
        }
        return advice;
    }

    // 3. Jadwal latihan / Program hari ini
    if (prompt.includes('jadwal') || prompt.includes('hari ini') || prompt.includes('program') || prompt.includes('latihan apa')) {
        return `[Mode Offline] Buka tab 'Latihan' untuk melihat rutinitas aktif terjadwal hari ini. Jika hari ini rest day, kamu bisa fokus pada pemulihan, mobilitas ringan, atau mencukupi kebutuhan langkah harianmu.`;
    }

    // 4. Stagnasi / Plateau
    if (prompt.includes('plateau') || prompt.includes('stuck') || prompt.includes('stagnan') || prompt.includes('mentok')) {
        return `[Mode Offline] Jika angkatanmu mentok di beban yang sama selama 2–3 sesi:\n\n1. Lakukan Deload: turunkan beban 10–15% selama 1 minggu untuk memberi sendi dan sistem saraf waktu regenerasi.\n2. Tingkatkan volume mikro: tambah 1–2 repetisi ekstra atau perlambat tempo negatif (eccentric 3 detik).\n3. Evaluasi asupan nutrisi dan tidur: otot butuh bahan bakar dan istirahat untuk tumbuh lebih kuat.`;
    }

    // 5. Default offline coach response
    return `[Mode Offline] Coach Logy sedang dalam mode offline tanpa koneksi internet. Kamu tetap bisa mencatat set latihan, melihat target beban otomatis di kartu latihan, dan mengecek kesiapan fisikmu secara offline!`;
}

