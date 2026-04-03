export const DEFAULT_OPENROUTER_MODEL = "arcee-ai/trinity-large-thinking";
export const DEFAULT_OPENROUTER_PROVIDER = "model-default";
export const DEFAULT_OPENROUTER_PROVIDER_SORT = "latency";

export const OPENROUTER_MODEL_PRESETS = [
  {
    id: "arcee-ai/trinity-large-thinking",
    label: "Arcee AI: Trinity Large Thinking",
  },
  {
    id: "arcee-ai/trinity-mini",
    label: "Arcee AI: Trinity Mini",
  },
  {
    id: "arcee-ai/maestro-reasoning",
    label: "Arcee AI: Maestro Reasoning",
  },
  {
    id: "google/gemini-3-flash-preview",
    label: "Google: Gemini 3 Flash Preview",
  },
  {
    id: "google/gemini-3.1-flash-lite-preview",
    label: "Google: Gemini 3.1 Flash Lite Preview",
  },
  {
    id: "google/gemini-2.5-flash",
    label: "Google: Gemini 2.5 Flash",
  },
  {
    id: "google/gemini-2.5-flash-lite",
    label: "Google: Gemini 2.5 Flash Lite",
  },
  {
    id: "google/gemini-2.5-pro",
    label: "Google: Gemini 2.5 Pro",
  },
  {
    id: "google/gemma-4-31b-it",
    label: "Google: Gemma 4 31B IT",
  },
  {
    id: "google/gemma-3-27b-it",
    label: "Google: Gemma 3 27B IT",
  },
  {
    id: "google/gemma-3-12b-it",
    label: "Google: Gemma 3 12B IT",
  },
  {
    id: "google/gemma-2-27b-it",
    label: "Google: Gemma 2 27B IT",
  },
];

export const OPENROUTER_PROVIDER_OPTIONS = [
  {
    value: "model-default",
    label: "Model Default",
    description: "Pins Arcee models to Arcee AI and keeps other models on OpenRouter auto.",
  },
  {
    value: "arcee-ai",
    label: "Arcee AI Only",
    description: "Hard-pin requests to the Arcee AI provider without fallbacks.",
  },
  {
    value: "auto",
    label: "OpenRouter Auto",
    description: "Let OpenRouter choose from matching providers.",
  },
];

export const OPENROUTER_PROVIDER_SORT_OPTIONS = [
  {
    value: "latency",
    label: "Fastest First",
    description: "Prefer lower latency responses.",
  },
  {
    value: "throughput",
    label: "Highest Throughput",
    description: "Prefer higher tokens-per-second routing.",
  },
  {
    value: "price",
    label: "Lowest Cost",
    description: "Prefer lower-cost routing.",
  },
];

export function sanitizeOpenRouterModel(modelId) {
  const normalized = String(modelId || "").trim();
  return normalized || DEFAULT_OPENROUTER_MODEL;
}

export function normalizeProviderPreference(value) {
  const normalized = String(value || "").trim();
  if (OPENROUTER_PROVIDER_OPTIONS.some((option) => option.value === normalized)) {
    return normalized;
  }
  return DEFAULT_OPENROUTER_PROVIDER;
}

export function normalizeProviderSort(value) {
  const normalized = String(value || "").trim();
  if (OPENROUTER_PROVIDER_SORT_OPTIONS.some((option) => option.value === normalized)) {
    return normalized;
  }
  return DEFAULT_OPENROUTER_PROVIDER_SORT;
}

export function resolveProviderRouting(modelId, providerPreference, sortPreference) {
  const model = sanitizeOpenRouterModel(modelId);
  const provider = normalizeProviderPreference(providerPreference);
  const sort = normalizeProviderSort(sortPreference);

  if (provider === "arcee-ai" || (provider === "model-default" && model.startsWith("arcee-ai/"))) {
    return {
      providerLabel: "Arcee AI",
      request: {
        only: ["arcee-ai"],
        sort,
        allow_fallbacks: false,
        require_parameters: true,
      },
    };
  }

  return {
    providerLabel: "OpenRouter Auto",
    request: {
      sort,
      require_parameters: true,
    },
  };
}
