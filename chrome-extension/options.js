import {
  DEFAULT_OPENROUTER_MODEL,
  OPENROUTER_MODEL_PRESETS,
  OPENROUTER_PROVIDER_OPTIONS,
  OPENROUTER_PROVIDER_SORT_OPTIONS,
  normalizeProviderPreference,
  normalizeProviderSort,
  sanitizeOpenRouterModel,
} from "./openrouter-config.js";

const apiKeyInput = document.querySelector("#api-key");
const modelInput = document.querySelector("#model");
const modelPresets = document.querySelector("#model-presets");
const providerInput = document.querySelector("#provider");
const providerSortInput = document.querySelector("#provider-sort");
const routingHint = document.querySelector("#routing-hint");
const saveButton = document.querySelector("#save");
const clearButton = document.querySelector("#clear");
const statusText = document.querySelector("#status-text");

boot();

function boot() {
  populateModelPresets();
  populateSelect(providerInput, OPENROUTER_PROVIDER_OPTIONS);
  populateSelect(providerSortInput, OPENROUTER_PROVIDER_SORT_OPTIONS);

  saveButton.addEventListener("click", saveSettings);
  clearButton.addEventListener("click", clearKey);
  modelInput.addEventListener("input", renderRoutingHint);
  providerInput.addEventListener("change", renderRoutingHint);
  providerSortInput.addEventListener("change", renderRoutingHint);

  loadSettings();
}

function populateModelPresets() {
  modelPresets.innerHTML = OPENROUTER_MODEL_PRESETS.map(
    (model) => `<option value="${escapeHtml(model.id)}">${escapeHtml(model.label)}</option>`,
  ).join("");
}

function populateSelect(select, options) {
  select.innerHTML = options
    .map(
      (option) =>
        `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`,
    )
    .join("");
}

async function loadSettings() {
  const stored = await chrome.storage.local.get([
    "openRouterApiKey",
    "openRouterModel",
    "openRouterProvider",
    "openRouterProviderSort",
  ]);

  apiKeyInput.value = stored.openRouterApiKey || "";
  modelInput.value = sanitizeOpenRouterModel(stored.openRouterModel || DEFAULT_OPENROUTER_MODEL);
  providerInput.value = normalizeProviderPreference(stored.openRouterProvider);
  providerSortInput.value = normalizeProviderSort(stored.openRouterProviderSort);
  renderRoutingHint();
}

async function saveSettings() {
  await chrome.storage.local.set({
    openRouterApiKey: apiKeyInput.value.trim(),
    openRouterModel: sanitizeOpenRouterModel(modelInput.value),
    openRouterProvider: normalizeProviderPreference(providerInput.value),
    openRouterProviderSort: normalizeProviderSort(providerSortInput.value),
  });

  renderRoutingHint();
  statusText.textContent = "Settings saved locally.";
}

async function clearKey() {
  apiKeyInput.value = "";
  await chrome.storage.local.set({
    openRouterApiKey: "",
  });

  statusText.textContent = "OpenRouter API key removed.";
}

function renderRoutingHint() {
  const model = sanitizeOpenRouterModel(modelInput.value);
  const provider = normalizeProviderPreference(providerInput.value);
  const sort = normalizeProviderSort(providerSortInput.value);
  const sortLabel =
    OPENROUTER_PROVIDER_SORT_OPTIONS.find((option) => option.value === sort)?.label ||
    "Fastest First";

  if (provider === "arcee-ai") {
    routingHint.textContent = `Requests will be hard-pinned to Arcee AI with ${sortLabel.toLowerCase()} priority.`;
    return;
  }

  if (provider === "auto") {
    routingHint.textContent = `Requests will use OpenRouter auto routing with ${sortLabel.toLowerCase()} priority.`;
    return;
  }

  routingHint.textContent = model.startsWith("arcee-ai/")
    ? `Model default will pin ${model} to Arcee AI with ${sortLabel.toLowerCase()} priority.`
    : `Model default will keep ${model} on OpenRouter auto with ${sortLabel.toLowerCase()} priority.`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
