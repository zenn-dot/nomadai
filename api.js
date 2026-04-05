/**
 * ТАРИХ — Backend Integration (Production Ready)
 * Обычный скрипт (без ES modules) — работает с file:// и с локальным сервером.
 */

const supabaseNs = window.supabase;
const createClientFn =
  supabaseNs && typeof supabaseNs.createClient === "function"
    ? supabaseNs.createClient
    : null;

const CONFIG = {
  SUPABASE_URL: "https://YOUR_PROJECT.supabase.co", // ЗАМЕНИТЬ
  SUPABASE_ANON: "sb_publishable_rePLwFf9vVTKoWrXpVuuNw_TGNgvL1O", // ЗАМЕНИТЬ
  ALEM_LLM_URL: "https://api.alem.ai/v1",
  ALEM_LLM_KEY: "YOUR_ALEM_LLM_KEY", // ЗАМЕНИТЬ
  ALEM_MODEL: "AlemLLM",
  /** Модель с поддержкой изображений (OpenAI-совместимый multimodal), напр. gpt-4o */
  ALEM_VISION_MODEL: "",
  RAGFLOW_URL: "https://ragflow.alem.ai/api",
  RAGFLOW_KEY: "YOUR_RAGFLOW_KEY", // ЗАМЕНИТЬ
  RAGFLOW_DATASET: "kazakhstan-history",
  STT_URL: "https://api.alem.ai/v1/audio",
  TTS_URL: "https://api.alem.ai/v1/tts",
  T2I_URL: "https://api.alem.ai/v1/images",
  LANGFUSE_URL: "https://langfuse.alem.ai",
  LANGFUSE_KEY: "YOUR_LANGFUSE_KEY", // ЗАМЕНИТЬ
  N8N_WEBHOOK: "https://n8n.alem.ai/webhook/tarikh",
};

(function mergeTarikhEnv() {
  const e =
    typeof window !== "undefined" && window.TARIKH_ENV ? window.TARIKH_ENV : {};
  if (e.SUPABASE_URL) CONFIG.SUPABASE_URL = e.SUPABASE_URL;
  if (e.SUPABASE_ANON) CONFIG.SUPABASE_ANON = e.SUPABASE_ANON;
  if (e.ALEM_LLM_KEY) CONFIG.ALEM_LLM_KEY = e.ALEM_LLM_KEY;
  if (e.OPENAI_API_KEY) CONFIG.ALEM_LLM_KEY = e.OPENAI_API_KEY;
  if (e.ALEM_MODEL) CONFIG.ALEM_MODEL = e.ALEM_MODEL;
  if (e.OPENAI_MODEL) CONFIG.ALEM_MODEL = e.OPENAI_MODEL;
  if (e.ALEM_VISION_MODEL) CONFIG.ALEM_VISION_MODEL = e.ALEM_VISION_MODEL;
  if (e.OPENAI_VISION_MODEL) CONFIG.ALEM_VISION_MODEL = e.OPENAI_VISION_MODEL;
  if (e.ALEM_LLM_URL) CONFIG.ALEM_LLM_URL = e.ALEM_LLM_URL;
  if (e.OPENAI_BASE_URL) {
    const u = String(e.OPENAI_BASE_URL).replace(/\/$/, "");
    CONFIG.ALEM_LLM_URL = u.endsWith("/v1") ? u : `${u}/v1`;
  } else if (e.OPENAI_API_KEY && !e.ALEM_LLM_URL) {
    CONFIG.ALEM_LLM_URL = "https://api.openai.com/v1";
  }
  if (e.OPENAI_API_KEY && !e.ALEM_MODEL && !e.OPENAI_MODEL) {
    CONFIG.ALEM_MODEL = "gpt-4o-mini";
  }
})();

let supabase = null;
if (
  createClientFn &&
  CONFIG.SUPABASE_URL &&
  !CONFIG.SUPABASE_URL.includes("YOUR_PROJECT")
) {
  try {
    supabase = createClientFn(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON);
  } catch (e) {
    console.warn("Supabase init:", e);
  }
}

// Вспомогательная функция для мониторинга
async function tracedLLMCall(name, fn) {
  const traceId = crypto.randomUUID();
  const start = Date.now();
  try {
    const result = await fn();
    if (CONFIG.LANGFUSE_KEY !== "YOUR_LANGFUSE_KEY") {
      fetch(`${CONFIG.LANGFUSE_URL}/api/public/traces`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${CONFIG.LANGFUSE_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          id: traceId,
          name,
          latency: Date.now() - start,
          metadata: { model: CONFIG.ALEM_MODEL },
        }),
      }).catch(() => {});
    }
    return result;
  } catch (err) {
    console.error(`Trace Error [${name}]:`, err);
    throw err;
  }
}

// --- AUTH ---
const Auth = {
  async register(email, password, name, region) {
    if (!supabase) {
      throw new Error(
        "Supabase не подключён: укажите SUPABASE_URL в api.js или откройте сайт через HTTP.",
      );
    }
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    await supabase.from("profiles").insert({ id: data.user.id, name, region });
    return data;
  },
  async login(email, password) {
    if (!supabase) {
      throw new Error(
        "Supabase не подключён: укажите SUPABASE_URL в api.js или откройте сайт через HTTP.",
      );
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (error) throw error;
    return data;
  },
};

// --- CITIES & PERIODS ---
const Cities = {
  async getBySlug(slug) {
    const { data, error } = await supabase
      .from("cities")
      .select(`*, periods(*)`)
      .eq("slug", slug)
      .single();
    if (error) throw error;
    return data;
  },
};

// --- AI GENERATION (AlemLLM) ---
const HistoryAI = {
  async generateCityHistory(cityName, period, language = "ru") {
    return tracedLLMCall("generate-city-history", async () => {
      const periodNames = {
        0: "саки",
        1: "тюрки",
        2: "ханство",
        3: "современность",
      };
      const response = await fetch(`${CONFIG.ALEM_LLM_URL}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${CONFIG.ALEM_LLM_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: CONFIG.ALEM_MODEL,
          messages: [
            { role: "system", content: `Вы гид по истории Казахстана.` },
            {
              role: "user",
              content: `Расскажи про ${cityName} в период ${periodNames[period]}.`,
            },
          ],
        }),
      });
      const data = await response.json();
      return data.choices[0].message.content;
    });
  },

  /**
   * Орна — диалог: фото места/памятника/портрета + вопрос о прошлом Казахстана.
   * @param {Array<{role:string,content:string}>} priorMessages
   * @param {string} userText
   * @param {{ base64: string, mime: string } | null} image
   */
  async guideOrna(priorMessages, userText, image) {
    const keyBad =
      !CONFIG.ALEM_LLM_KEY || CONFIG.ALEM_LLM_KEY === "YOUR_ALEM_LLM_KEY";
    if (keyBad) {
      return (
        "Сейчас API ключ LLM не настроен. Добавьте `ALEM_LLM_KEY` (и при необходимости `ALEM_VISION_MODEL`) " +
        "в `window.TARIKH_ENV` в index.html / guide.html или в api.js. " +
        "После этого я смогу разбирать фотографии и отвечать как исторический гид.\n\n" +
        "Пока кратко: пришлите описание места или имя личности — в полной версии я свяжу это с историей Великой степи, " +
        "городами вроде Туркестана, Алматы, Астаны и эпохами от саков до независимого Казахстана."
      );
    }

    const visionModel =
      CONFIG.ALEM_VISION_MODEL && CONFIG.ALEM_VISION_MODEL.trim()
        ? CONFIG.ALEM_VISION_MODEL.trim()
        : CONFIG.ALEM_MODEL;

    const system = `Ты — Орна, тёплый и точный AI-гид исторического портала «ТАРИХ» (Казахстан).
Если пользователь прислал изображение: опиши, что видишь (архитектура, ландшафт, мемориал, портрет, документ, карта), осторожно предположи возможное место или эпоху, затем расскажи историю этого типа места или региона Казахстана — как развивалась территория, какие народы и события с ней связаны.
Если это портрет или памятник личности — кратко опиши биографию и вклад в историю Казахстана или соседних степных культур.
Пиши на русском, без выдуманных фактов: если не уверена в идентификации по фото, прямо скажи об этом и дай общий исторический контекст.
Не выдавай себя за официальный музейный экскурсовод; ты образовательный помощник.`;

    const text =
      userText.trim() ||
      (image && image.base64
        ? "Расскажи, что на снимке, какое это может быть место в Казахстане или рядом, и каково прошлое этой местности или человека."
        : "Расскажи об истории Казахстана — выбери интересный угол.");

    const hasImage = !!(image && image.base64 && image.mime);
    const userMessage = hasImage
      ? {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: {
                url: `data:${image.mime};base64,${image.base64}`,
              },
            },
            { type: "text", text },
          ],
        }
      : { role: "user", content: text };

    const messages = [
      { role: "system", content: system },
      ...(priorMessages || []).filter(
        (m) => m.role === "user" || m.role === "assistant",
      ),
      userMessage,
    ];

    return tracedLLMCall("orna-guide", async () => {
      const response = await fetch(`${CONFIG.ALEM_LLM_URL}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${CONFIG.ALEM_LLM_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: visionModel,
          messages,
          max_tokens: 2500,
        }),
      });
      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`LLM ${response.status}: ${errText.slice(0, 200)}`);
      }
      const data = await response.json();
      const msg = data.choices?.[0]?.message?.content;
      if (!msg) throw new Error("Пустой ответ модели");
      return msg;
    });
  },
};

// --- AUDIO (TTS) ---
const AudioGuide = {
  async generateAudio(text, language = "ru") {
    const response = await fetch(`${CONFIG.TTS_URL}/speech`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${CONFIG.ALEM_LLM_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        input: text,
        voice: language === "kz" ? "kazakh-female" : "russian-male",
        model: "Speech-to-text Kazakh",
      }),
    });
    const blob = await response.blob();
    return URL.createObjectURL(blob);
  },
};

// --- IMAGE (T2I) ---
const HistoryImage = {
  async generate(cityName, period) {
    const response = await fetch(`${CONFIG.T2I_URL}/generations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${CONFIG.ALEM_LLM_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "Text-to-Image",
        prompt: `Historical ${cityName}, Kazakhstan, period ${period}, high quality illustration`,
        n: 1,
        size: "1024x576",
      }),
    });
    const data = await response.json();
    return data.data?.[0]?.url;
  },
};

// --- MAIN API ---
const TarikhAPI = {
  async loadCityPeriod(citySlug, periodIdx, language = "ru") {
    if (!supabase) {
      throw new Error("Supabase не настроен — см. api.js");
    }
    let city = await Cities.getBySlug(citySlug).catch(() => null);
    let period = city?.periods?.find((p) => p.period_idx === periodIdx);

    if (!period || !period.content_ru) {
      const cityName = city?.name_ru || citySlug;
      const content = await HistoryAI.generateCityHistory(
        cityName,
        periodIdx,
        language,
      );
      const imageUrl = await HistoryImage.generate(cityName, periodIdx);

      // Сохраняем в базу (кешируем)
      const { data } = await supabase
        .from("periods")
        .upsert({
          city_id: city?.id,
          period_idx: periodIdx,
          content_ru: content,
          image_url: imageUrl,
        })
        .select()
        .single();
      period = data || { content_ru: content, image_url: imageUrl };
    }
    return period;
  },
  async getAudioGuide(text) {
    return AudioGuide.generateAudio(text);
  },
};

window.TarikhAPI = TarikhAPI;
window.Auth = Auth;
window.HistoryAI = HistoryAI;
window.TarikhCONFIG = CONFIG;
window.TarikhSupabase = {
  isReady: () => !!supabase,
};
