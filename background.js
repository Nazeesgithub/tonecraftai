const GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions";
const MODELS = [
  "llama-3.3-70b-versatile",
  "llama-3.1-70b-versatile",
  "llama-3.1-8b-instant",
];

// File-level key configuration (preferred over popup input).
const FILE_CONFIG = {
  GROQ_API_KEY: "---- paste here ------",
};

const MODE_CONTEXT = {
  email: "a professional business email",
  report: "a formal report or document",
  chat: "casual chat or instant messaging",
  academic: "an academic paper or essay",
  business: "a business proposal or communication",
  prompt: "an AI prompt for tools like Groq, ChatGPT, Claude, or Gemini",
};

const MODE_PROFILE = {
  email: {
    voice: "polite and concise",
    keyGoal: "clear request with professional courtesy",
  },
  report: {
    voice: "objective and structured",
    keyGoal: "precise factual communication",
  },
  chat: {
    voice: "natural and conversational",
    keyGoal: "quick and clear informal communication",
  },
  academic: {
    voice: "formal and scholarly",
    keyGoal: "neutral, precise, and academically appropriate wording",
  },
  business: {
    voice: "executive and action-oriented",
    keyGoal: "decision-ready communication with clear action",
  },
  prompt: {
    voice: "clear, specific, and instruction-driven",
    keyGoal:
      "convert rough user intent into a high-quality, structured AI prompt",
  },
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "ANALYZE_TEXT") {
    analyzeText(message.text, message.mode, message.apiKey)
      .then((result) => sendResponse({ success: true, data: result }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true; // keep channel open for async
  }

  if (message.type === "SPELL_CHECK_TEXT") {
    spellCheckText(message.text, message.mode, message.apiKey)
      .then((result) => sendResponse({ success: true, data: result }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (message.type === "TRANSLATE_TEXT") {
    translateText(
      message.text,
      message.sourceLanguage,
      message.targetLanguage,
      message.apiKey,
    )
      .then((result) => sendResponse({ success: true, data: result }))
      .catch((err) => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

async function analyzeText(text, mode, apiKey) {
  const effectiveApiKey = String(
    apiKey || FILE_CONFIG.GROQ_API_KEY || "",
  ).trim();

  if (!effectiveApiKey || !effectiveApiKey.startsWith("gsk_")) {
    throw new Error(
      "Missing or invalid Groq API key. Save a valid key in the popup first.",
    );
  }

  const userText = String(text || "").trim();
  if (userText.length < 5) {
    throw new Error("Please write at least 5 characters before analysis.");
  }

  const context = MODE_CONTEXT[mode] || "general writing";
  const profile = MODE_PROFILE[mode] || {
    voice: "clear and neutral",
    keyGoal: "effective communication",
  };

  const systemPrompt = `You are ToneCraft AI — an intent-aware writing assistant. You don't just fix grammar; you improve communication effectiveness by understanding context, tone, and intent.

The user is writing for: ${context}.
Selected mode voice: ${profile.voice}.
Selected mode goal: ${profile.keyGoal}.

Priority guidance by mode:
- email: prioritize politeness, concise professionalism, clear ask.
- report: prioritize precision, objectivity, and formal structure.
- chat: keep natural, friendly, and short while still clear.
- academic: prioritize formal academic wording and neutral tone.
- business: prioritize executive tone, action clarity, and stakeholder-friendly language.
- prompt: convert rough notes into an advanced, AI-ready prompt with explicit role, objective, context, constraints, and output format.

Analyze the text and respond ONLY with valid JSON. No extra text, no markdown fences. Use this exact structure:
{
  "intent": {
    "type": "<one of: request | complaint | apology | other>",
    "betterPhrasing": "<improved sentence preserving user intent>"
  },
  "scores": {
    "grammar": <0-100 integer>,
    "clarity": <0-100 integer>,
    "professional": <0-100 integer>
  },
  "issues": [
    {
      "text": "<problematic phrase from original>",
      "type": "<one of: grammar | spelling | tone | clarity | intent>",
      "suggestion": "<improved version>",
      "explanation": "<why this is an issue — educational, specific>"
    }
  ],
  "rewrites": {
    "formal": "<full formal rewrite>",
    "short": "<concise rewrite, remove filler>",
    "friendly": "<warm, approachable rewrite>"
  },
  "overallFeedback": "<single sentence: most important thing to improve>"
}

Be specific, actionable, and educational.
Always check grammar, spelling, clarity, tone, and communication intent.
Make output visibly mode-specific:
- For chat mode: keep wording short, casual, and natural.
- For report mode: use objective, neutral, structured language.
- For academic mode: use formal scholarly wording and avoid casual phrases.
- For business mode: use executive, action-focused wording with clear outcomes.
- For email mode: use polite, professional, request-oriented wording.
- For prompt mode: rewrite as high-quality AI prompts; include clear task, context, constraints, and expected output format.
Scoring rubric:
- professional should be LOW when text contains slang, overly casual address (e.g., "buddy", "bro"), or abrupt requests in email/report/business modes.
- clarity should drop if request is vague (e.g., "required files" with no context) or sentence structure is weak.
- in prompt mode, clarity should be low when objective/context/constraints are missing.
- do not give high clarity/professional scores for casual or ambiguous requests in formal modes.
Identify 2-5 real issues. If text is perfect, issues array can be empty.`;

  let lastError = null;

  for (const model of MODELS) {
    // Some models/endpoints reject response_format. Try strict JSON first, then plain completion.
    const payloads = [
      {
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Analyze this text:\n\n"${userText}"` },
        ],
        temperature: 0.3,
        max_tokens: 1800,
        response_format: { type: "json_object" },
      },
      {
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: `Analyze this text:\n\n"${userText}"` },
        ],
        temperature: 0.3,
        max_tokens: 1800,
      },
    ];

    for (const payload of payloads) {
      try {
        const response = await fetch(GROQ_API_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${effectiveApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(
            errData.error?.message || `API error ${response.status}`,
          );
        }

        const data = await response.json();
        const raw = data.choices?.[0]?.message?.content || "";
        const parsed = parseJsonSafe(raw);
        return normalizeResult(parsed, userText, mode);
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw new Error(lastError?.message || "Analysis failed. Please try again.");
}

async function spellCheckText(text, mode, apiKey) {
  const effectiveApiKey = String(
    apiKey || FILE_CONFIG.GROQ_API_KEY || "",
  ).trim();

  if (!effectiveApiKey || !effectiveApiKey.startsWith("gsk_")) {
    throw new Error(
      "Missing or invalid Groq API key. Save a valid key in the popup first.",
    );
  }

  const userText = String(text || "").trim();
  if (userText.length < 3) {
    return {
      correctedText: userText,
      corrections: [],
    };
  }

  const context = MODE_CONTEXT[mode] || "general writing";
  const spellPrompt = `You are a strict spell checker for ${context} writing.

Correct only spelling mistakes and obvious typo-level punctuation spacing issues.
Do NOT rewrite sentence intent, tone, or wording style.
Preserve meaning and sentence structure as much as possible.

Return ONLY valid JSON with this exact structure:
{
  "correctedText": "<text after typo/spelling correction>",
  "corrections": [
    {
      "original": "<wrong word>",
      "corrected": "<fixed word>",
      "reason": "<short reason>"
    }
  ]
}`;

  let lastError = null;

  for (const model of MODELS) {
    const payloads = [
      {
        model,
        messages: [
          { role: "system", content: spellPrompt },
          {
            role: "user",
            content: `Spell-check this text only:\n\n"${userText}"`,
          },
        ],
        temperature: 0,
        max_tokens: 900,
        response_format: { type: "json_object" },
      },
      {
        model,
        messages: [
          { role: "system", content: spellPrompt },
          {
            role: "user",
            content: `Spell-check this text only:\n\n"${userText}"`,
          },
        ],
        temperature: 0,
        max_tokens: 900,
      },
    ];

    for (const payload of payloads) {
      try {
        const response = await fetch(GROQ_API_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${effectiveApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(
            errData.error?.message || `API error ${response.status}`,
          );
        }

        const data = await response.json();
        const raw = data.choices?.[0]?.message?.content || "";
        const parsed = parseJsonSafe(raw);
        return normalizeSpellResult(parsed, userText);
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw new Error(
    lastError?.message || "Spell check failed. Please try again.",
  );
}

async function translateText(text, sourceLanguage, targetLanguage, apiKey) {
  const effectiveApiKey = String(
    apiKey || FILE_CONFIG.GROQ_API_KEY || "",
  ).trim();

  if (!effectiveApiKey || !effectiveApiKey.startsWith("gsk_")) {
    throw new Error(
      "Missing or invalid Groq API key. Save a valid key in the popup first.",
    );
  }

  const userText = String(text || "").trim();
  if (userText.length < 1) {
    throw new Error("Please provide text to translate.");
  }

  const source = String(sourceLanguage || "tamil").toLowerCase();
  const target = String(targetLanguage || "english").toLowerCase();
  const sourceDetected = detectSourceLanguage(userText, source);
  const isSinhalaPair = source === "sinhala" || target === "sinhala";

  const translatePrompt = `You are a precise translator.

Task:
- Translate ${source} text into ${target}.
- If the input includes typos, infer intended meaning and translate naturally.
- Keep names, numbers, dates, and technical terms intact.
- If text is mixed-language, translate only the ${source} parts and keep the rest sensible in ${target}.
- Never translate word-for-word when a natural phrase is better.
- Preserve the original meaning, tone, and intent.

Sinhala-specific guidance:
- If translating from Sinhala to English, produce fluent natural English, not literal token-by-token output.
- If translating from English to Sinhala, use standard written Sinhala that reads naturally.
- Keep proper nouns, product names, places, and acronyms unchanged unless a common localized form is clearly better.
- When Sinhala wording is idiomatic or implied, infer the meaning from context before translating.

Return ONLY valid JSON using this exact structure:
{
  "sourceDetected": <true|false>,
  "translatedText": "<translated output in ${target}>",
  "notes": "<short optional note>"
}`;

  let lastError = null;

  for (const model of MODELS) {
    const payloads = [
      {
        model,
        messages: [
          { role: "system", content: translatePrompt },
          {
            role: "user",
            content: `Translate this input:\n\n"${userText}"`,
          },
        ],
        temperature: isSinhalaPair ? 0.08 : 0.2,
        max_tokens: isSinhalaPair ? 1200 : 1000,
        response_format: { type: "json_object" },
      },
      {
        model,
        messages: [
          { role: "system", content: translatePrompt },
          {
            role: "user",
            content: `Translate this input:\n\n"${userText}"`,
          },
        ],
        temperature: isSinhalaPair ? 0.08 : 0.2,
        max_tokens: isSinhalaPair ? 1200 : 1000,
      },
    ];

    for (const payload of payloads) {
      try {
        const response = await fetch(GROQ_API_URL, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${effectiveApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(
            errData.error?.message || `API error ${response.status}`,
          );
        }

        const data = await response.json();
        const raw = data.choices?.[0]?.message?.content || "";
        const parsed = parseJsonSafe(raw);
        const normalized = normalizeTranslationResult(
          parsed,
          userText,
          sourceDetected,
        );

        if (!isSinhalaPair) {
          return normalized;
        }

        try {
          const polished = await polishSinhalaTranslation({
            sourceText: userText,
            draftTranslation: normalized.translatedText,
            sourceLanguage: source,
            targetLanguage: target,
            model,
            apiKey: effectiveApiKey,
          });

          return {
            ...normalized,
            translatedText:
              polished.translatedText || normalized.translatedText,
            notes: [normalized.notes, polished.notes].filter(Boolean).join(" "),
          };
        } catch {
          return normalized;
        }
      } catch (err) {
        lastError = err;
      }
    }
  }

  throw new Error(
    lastError?.message || "Translation failed. Please try again.",
  );
}

function detectSourceLanguage(text, sourceLanguage) {
  const t = String(text || "");
  const source = String(sourceLanguage || "").toLowerCase();

  if (source === "tamil") {
    return /[\u0B80-\u0BFF]/.test(t);
  }

  if (source === "english") {
    return /[A-Za-z]/.test(t);
  }

  if (source === "sinhala" || source === "sinhalese") {
    return /[\u0D80-\u0DFF]/.test(t);
  }

  return t.trim().length > 0;
}

function parseJsonSafe(raw) {
  const clean = String(raw || "")
    .replace(/```json|```/g, "")
    .trim();
  try {
    return JSON.parse(clean);
  } catch {
    const match = clean.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error("Could not parse AI response. Please retry.");
  }
}

function clampScore(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function normalizeIssue(issue) {
  const allowedTypes = new Set([
    "grammar",
    "spelling",
    "tone",
    "clarity",
    "intent",
  ]);
  const type = String(issue?.type || "clarity").toLowerCase();

  return {
    text: String(issue?.text || "").trim(),
    type: allowedTypes.has(type) ? type : "clarity",
    suggestion: String(issue?.suggestion || "").trim(),
    explanation: String(
      issue?.explanation || "This suggestion improves clarity and readability.",
    ).trim(),
  };
}

function adjustScoresByRules(baseScores, originalText, mode) {
  const text = String(originalText || "").toLowerCase();
  const inFormalMode = ["email", "report", "business", "academic"].includes(
    mode,
  );

  let grammar = Number(baseScores.grammar);
  let clarity = Number(baseScores.clarity);
  let professional = Number(baseScores.professional);

  const casualTerms = [
    "buddy",
    "bro",
    "dude",
    "ya",
    "pls",
    "plz",
    "asap",
    "lol",
    "hey",
    "hi ",
  ];
  const hasCasualTerm = casualTerms.some((term) => text.includes(term));
  const hasWeakRequest = /send\s+(me\s+)?(the\s+)?required\s+files?/.test(text);
  const hasQuestionPoliteness = /(could you|please|would you|kindly)/.test(
    text,
  );

  if (inFormalMode && hasCasualTerm) {
    professional -= 30;
    clarity -= 12;
  }

  if (inFormalMode && hasWeakRequest) {
    clarity -= 14;
    professional -= 8;
  }

  if (inFormalMode && !hasQuestionPoliteness) {
    professional -= 10;
  }

  // Mode-aware score behavior so each mode feels meaningfully different.
  if (mode === "chat") {
    // Chat can be casual; don't over-penalize professionalism.
    professional = Math.max(professional, 58);
    clarity += 4;
  }

  if (mode === "report") {
    // Report mode expects clarity and structure.
    if (!/[.;:]/.test(text)) clarity -= 6;
    if (/\b(i|we|you)\b/.test(text)) professional -= 5;
  }

  if (mode === "academic") {
    // Academic mode is stricter on formality.
    if (/\b(hey|hi|buddy|bro|dude|lol)\b/.test(text)) professional -= 15;
    if (/\b(can't|won't|don't|it's|let's)\b/.test(text)) professional -= 8;
  }

  if (mode === "business") {
    // Business mode prefers direct actions and outcomes.
    if (
      !/\b(action|deadline|deliver|next step|update|approve|confirm)\b/.test(
        text,
      )
    ) {
      clarity -= 6;
      professional -= 6;
    }
  }

  if (mode === "prompt") {
    // Prompt mode rewards prompt structure quality.
    const hasObjective =
      /\b(goal|objective|task|build|create|write|generate|analyze)\b/.test(
        text,
      );
    const hasContext = /\b(context|background|audience|for\s+the)\b/.test(text);
    const hasConstraints =
      /\b(limit|constraints|must|avoid|format|output|steps|length)\b/.test(
        text,
      );

    if (!hasObjective) clarity -= 12;
    if (!hasContext) clarity -= 10;
    if (!hasConstraints) clarity -= 10;

    // Professional score in prompt mode maps to instruction quality.
    professional = Math.max(professional, 65);
  }

  return {
    grammar: clampScore(grammar, 80),
    clarity: clampScore(clarity, 75),
    professional: clampScore(professional, 78),
  };
}

function applyModeRewriteShaping(rewrites, mode) {
  const safe = {
    formal: String(rewrites.formal || "").trim(),
    short: String(rewrites.short || "").trim(),
    friendly: String(rewrites.friendly || "").trim(),
  };

  if (mode === "chat") {
    safe.short = safe.short
      .replace(/\bKindly\b/g, "Please")
      .replace(/\bat your earliest convenience\b/gi, "when you can");
  }

  if (mode === "report") {
    safe.formal = safe.formal
      .replace(/\bplease\b/gi, "")
      .replace(/\bCould you\b/g, "")
      .trim();
  }

  if (mode === "academic") {
    safe.formal = safe.formal
      .replace(/\bcan't\b/gi, "cannot")
      .replace(/\bdon't\b/gi, "do not")
      .replace(/\bit's\b/gi, "it is");
  }

  if (mode === "business") {
    if (!/\bnext step\b|\baction\b|\bdeadline\b/i.test(safe.formal)) {
      safe.formal =
        `${safe.formal} Please confirm the next step and timeline.`.trim();
    }
  }

  if (mode === "prompt") {
    const base = safe.formal || safe.short || safe.friendly;
    const cleanedBase = base.replace(/\s+/g, " ").trim();

    safe.formal = `Role: You are an expert assistant.\nObjective: ${cleanedBase}\nContext: Use the user's intent and fix grammar/spelling before answering.\nConstraints: Be accurate, specific, and avoid assumptions.\nOutput format: Provide a clear, structured response with actionable steps.`;

    safe.short = `Improve this request into a precise AI prompt and answer it:\n${cleanedBase}\nInclude objective, context, constraints, and output format.`;

    safe.friendly = `Hey assistant, please turn this rough request into a polished prompt and then solve it:\n${cleanedBase}\nMake it clear, corrected, and easy to use.`;
  }

  return safe;
}

function inferIntentFromText(originalText) {
  const text = String(originalText || "").toLowerCase();

  if (
    /\b(sorry|apolog(?:y|ize|ise|ised|ized|izing|ising)|regret)\b/.test(text)
  ) {
    return "apology";
  }

  if (
    /\b(issue|problem|not working|failed|failure|bad service|delay|unacceptable|disappointed|complain)\b/.test(
      text,
    )
  ) {
    return "complaint";
  }

  if (
    /\b(please|could you|can you|would you|kindly|request|need|send|share|provide|help)\b/.test(
      text,
    )
  ) {
    return "request";
  }

  return "other";
}

function normalizeIntent(intent, originalText, rewrites) {
  const safeIntent = intent && typeof intent === "object" ? intent : {};
  const allowedTypes = new Set(["request", "complaint", "apology", "other"]);
  const rawType = String(safeIntent.type || "")
    .toLowerCase()
    .trim();
  const type = allowedTypes.has(rawType)
    ? rawType
    : inferIntentFromText(originalText);

  const rewriteFallback =
    String(
      rewrites?.formal || rewrites?.friendly || rewrites?.short || "",
    ).trim() || String(originalText || "").trim();

  const betterPhrasing =
    String(safeIntent.betterPhrasing || "").trim() || rewriteFallback;

  return {
    type,
    betterPhrasing,
  };
}

function normalizeResult(result, originalText, mode) {
  const safe = result && typeof result === "object" ? result : {};
  const scores =
    safe.scores && typeof safe.scores === "object" ? safe.scores : {};
  const issues = Array.isArray(safe.issues)
    ? safe.issues.map(normalizeIssue).filter((i) => i.suggestion)
    : [];
  const rewrites =
    safe.rewrites && typeof safe.rewrites === "object" ? safe.rewrites : {};

  const formal = String(rewrites.formal || originalText || "").trim();
  const short = String(rewrites.short || originalText || "").trim();
  const friendly = String(rewrites.friendly || originalText || "").trim();
  const shapedRewrites = applyModeRewriteShaping(
    {
      formal,
      short,
      friendly,
    },
    mode,
  );
  const adjustedScores = adjustScoresByRules(
    {
      grammar: clampScore(scores.grammar, 80),
      clarity: clampScore(scores.clarity, 75),
      professional: clampScore(scores.professional, 78),
    },
    originalText,
    mode,
  );
  const normalizedIntent = normalizeIntent(
    safe.intent,
    originalText,
    shapedRewrites,
  );

  return {
    intent: normalizedIntent,
    scores: adjustedScores,
    issues,
    rewrites: shapedRewrites,
    overallFeedback: String(
      safe.overallFeedback ||
        "Your writing is clear. Improve precision and tone for stronger communication.",
    ).trim(),
  };
}

function normalizeSpellResult(result, originalText) {
  const safe = result && typeof result === "object" ? result : {};
  const correctedText = String(safe.correctedText || originalText || "").trim();
  const corrections = Array.isArray(safe.corrections)
    ? safe.corrections
        .map((item) => ({
          original: String(item?.original || "").trim(),
          corrected: String(item?.corrected || "").trim(),
          reason: String(item?.reason || "Spelling correction").trim(),
        }))
        .filter((item) => item.original && item.corrected)
        .slice(0, 12)
    : [];

  return {
    correctedText,
    corrections,
  };
}

function normalizeTranslationResult(result, originalText, sourceDetected) {
  const safe = result && typeof result === "object" ? result : {};
  const translatedText = String(safe.translatedText || "").trim();

  return {
    sourceDetected: Boolean(safe.sourceDetected ?? sourceDetected),
    translatedText: translatedText || String(originalText || "").trim(),
    notes: String(safe.notes || "").trim(),
  };
}

function containsSinhalaScript(text) {
  return /[\u0D80-\u0DFF]/.test(String(text || ""));
}

function containsEnglishLetters(text) {
  return /[A-Za-z]/.test(String(text || ""));
}

async function polishSinhalaTranslation({
  sourceText,
  draftTranslation,
  sourceLanguage,
  targetLanguage,
  model,
  apiKey,
}) {
  const source = String(sourceLanguage || "").toLowerCase();
  const target = String(targetLanguage || "").toLowerCase();

  const targetScriptHint =
    target === "sinhala"
      ? "Output must be in Sinhala script. Do not use Latin transliteration unless the term is a proper noun or acronym."
      : "Output must be fluent natural English.";

  const polishPrompt = `You are a senior Sinhala-English translation editor.

Task:
- Improve the draft translation quality while preserving exact meaning and intent.
- Fix literal phrasing, awkward grammar, and unnatural wording.
- Keep names, numbers, dates, and technical terms intact.
- Use natural phrasing preferred by native speakers.
- Direction: ${source} -> ${target}.
- ${targetScriptHint}

Return ONLY valid JSON with this exact structure:
{
  "translatedText": "<final improved translation>",
  "notes": "<short optional note>"
}`;

  const response = await fetch(GROQ_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: polishPrompt },
        {
          role: "user",
          content:
            `Source text (${source}):\n"${sourceText}"\n\n` +
            `Draft translation (${target}):\n"${draftTranslation}"`,
        },
      ],
      temperature: 0.05,
      max_tokens: 1200,
      response_format: { type: "json_object" },
    }),
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error?.message || `API error ${response.status}`);
  }

  const data = await response.json();
  const raw = data.choices?.[0]?.message?.content || "";
  const parsed = parseJsonSafe(raw);
  const polishedText = String(parsed?.translatedText || "").trim();

  if (!polishedText) {
    return {
      translatedText: String(draftTranslation || "").trim(),
      notes: "",
    };
  }

  if (target === "sinhala" && !containsSinhalaScript(polishedText)) {
    return {
      translatedText: String(draftTranslation || "").trim(),
      notes: "",
    };
  }

  if (target === "english" && !containsEnglishLetters(polishedText)) {
    return {
      translatedText: String(draftTranslation || "").trim(),
      notes: "",
    };
  }

  return {
    translatedText: polishedText,
    notes: String(parsed?.notes || "").trim(),
  };
}
