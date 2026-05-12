import {
  DEFAULT_OPENROUTER_PROVIDER,
  OPENROUTER_MODEL_PRESETS,
  OPENROUTER_PROVIDER_OPTIONS,
  OPENROUTER_PROVIDER_SORT_OPTIONS,
  normalizeProviderPreference,
  normalizeProviderSort,
  sanitizeOpenRouterModel,
} from "./openrouter-config.js";

const SIDE_PANEL_PATH = "sidepanel.html";
const statusText = document.querySelector("#status-text");
const llmStatus = document.querySelector("#llm-status");
const urlInput = document.querySelector("#url-input");
const apiKeyInput = document.querySelector("#api-key");
const modelInput = document.querySelector("#model");
const modelPresets = document.querySelector("#model-presets");
const providerInput = document.querySelector("#provider");
const providerSortInput = document.querySelector("#provider-sort");
const routingHint = document.querySelector("#routing-hint");
const progressLabel = document.querySelector("#progress-label");
const progressCount = document.querySelector("#progress-count");
const progressFill = document.querySelector("#progress-fill");
const progressSteps = document.querySelector("#progress-steps");
const progressDetail = document.querySelector("#progress-detail");
const aiHandoffPill = document.querySelector("#ai-handoff-pill");
const aiHandoffHelp = document.querySelector("#ai-handoff-help");
const scanCurrentButton = document.querySelector("#scan-current");
const scanUrlButton = document.querySelector("#scan-url");
const openSidepanelButton = document.querySelector("#open-sidepanel");
const copyAgentBriefButton = document.querySelector("#copy-agent-brief");
const saveSettingsButton = document.querySelector("#save-settings");
const clearKeyButton = document.querySelector("#clear-key");

const viewState = {
  launchBusy: false,
  auditRunning: false,
  copyBusy: false,
  lastReport: null,
};

boot();

function boot() {
  populateModelPresets();
  populateSelect(providerInput, OPENROUTER_PROVIDER_OPTIONS);
  populateSelect(providerSortInput, OPENROUTER_PROVIDER_SORT_OPTIONS);

  scanCurrentButton.addEventListener("click", () => runAudit({ mode: "current" }));
  scanUrlButton.addEventListener("click", () =>
    runAudit({ mode: "url", url: urlInput.value.trim() }),
  );
  openSidepanelButton.addEventListener("click", openSidePanel);
  copyAgentBriefButton.addEventListener("click", copyAgentBrief);
  saveSettingsButton.addEventListener("click", saveSettings);
  clearKeyButton.addEventListener("click", clearKey);
  modelInput.addEventListener("input", renderRoutingHint);
  providerInput.addEventListener("change", renderRoutingHint);
  providerSortInput.addEventListener("change", renderRoutingHint);
  chrome.storage.onChanged.addListener(handleStorageChange);

  restoreState();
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

async function restoreState() {
  const storage = await chrome.storage.local.get([
    "openRouterApiKey",
    "openRouterModel",
    "openRouterProvider",
    "openRouterProviderSort",
    "auditState",
    "lastReport",
  ]);

  apiKeyInput.value = storage.openRouterApiKey || "";
  modelInput.value = sanitizeOpenRouterModel(storage.openRouterModel);
  providerInput.value = normalizeProviderPreference(storage.openRouterProvider);
  providerSortInput.value = normalizeProviderSort(storage.openRouterProviderSort);
  updateLlmStatus(Boolean((storage.openRouterApiKey || "").trim()));
  renderRoutingHint();
  renderAuditState(storage.auditState || null);
  renderAiHandoff(storage.lastReport || null);
}

async function runAudit(payload) {
  if (payload.mode === "url" && !payload.url) {
    statusText.textContent = "Enter a URL before launching a URL audit.";
    return;
  }

  setLaunchBusy(true);
  statusText.textContent =
    payload.mode === "current"
      ? "Launching a live audit on the current page."
      : "Opening the requested URL and launching the audit.";

  try {
    await ensureSidePanelOpen();

    const response = await chrome.runtime.sendMessage({
      type: "RUN_AUDIT",
      ...payload,
    });

    if (!response?.ok) {
      throw new Error(response?.error || "Could not start the audit.");
    }

    statusText.textContent =
      payload.mode === "current"
        ? "Live current-page audit started. Watch the step tracker below or in the side panel."
        : "URL audit started. Watch the step tracker below or in the side panel.";
  } catch (error) {
    statusText.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    setLaunchBusy(false);
  }
}

async function openSidePanel() {
  setLaunchBusy(true);
  try {
    await ensureSidePanelOpen();
    statusText.textContent = "Side panel opened for the active tab.";
  } catch (error) {
    statusText.textContent = error instanceof Error ? error.message : String(error);
  } finally {
    setLaunchBusy(false);
  }
}

async function saveSettings() {
  await chrome.storage.local.set({
    openRouterApiKey: apiKeyInput.value.trim(),
    openRouterModel: sanitizeOpenRouterModel(modelInput.value),
    openRouterProvider: normalizeProviderPreference(providerInput.value),
    openRouterProviderSort: normalizeProviderSort(providerSortInput.value),
  });

  updateLlmStatus(Boolean(apiKeyInput.value.trim()));
  renderRoutingHint();
  statusText.textContent = "API settings saved locally in this Chrome profile.";
}

async function clearKey() {
  apiKeyInput.value = "";
  await chrome.storage.local.set({
    openRouterApiKey: "",
  });

  updateLlmStatus(false);
  statusText.textContent = "OpenRouter key removed.";
}

function handleStorageChange(changes, areaName) {
  if (areaName !== "local") {
    return;
  }

  if (changes.openRouterApiKey) {
    apiKeyInput.value = changes.openRouterApiKey.newValue || "";
    updateLlmStatus(Boolean((changes.openRouterApiKey.newValue || "").trim()));
  }

  if (changes.openRouterModel) {
    modelInput.value = sanitizeOpenRouterModel(changes.openRouterModel.newValue);
  }

  if (changes.openRouterProvider) {
    providerInput.value = normalizeProviderPreference(changes.openRouterProvider.newValue);
  }

  if (changes.openRouterProviderSort) {
    providerSortInput.value = normalizeProviderSort(changes.openRouterProviderSort.newValue);
  }

  if (
    changes.openRouterModel ||
    changes.openRouterProvider ||
    changes.openRouterProviderSort
  ) {
    renderRoutingHint();
  }

  if (changes.auditState) {
    renderAuditState(changes.auditState.newValue || null);
  }

  if (changes.lastReport) {
    renderAiHandoff(changes.lastReport.newValue || null);
  }
}

function renderAuditState(auditState) {
  const status = auditState?.status || "idle";
  viewState.auditRunning = status === "running";
  updateAuditControls();

  if (status === "running") {
    statusText.textContent =
      auditState.message || "Audit running. Results are being prepared in the side panel.";
  } else if (status === "completed") {
    statusText.textContent =
      auditState.message ||
      `Last audit completed with ${auditState.summary?.totalFindings || 0} findings.`;
  } else if (status === "error") {
    statusText.textContent = auditState.error || auditState.message || "The last audit failed.";
  } else {
    statusText.textContent = "No audit is running.";
  }

  renderProgress(auditState?.progress || null, status, auditState?.detail || "");
}

function renderProgress(progress, status, detailText) {
  if (!progress) {
    progressLabel.textContent = "Waiting for audit";
    progressCount.textContent = "0 / 0";
    progressFill.style.width = "0%";
    progressSteps.innerHTML = `<span class="step-chip idle">Idle</span>`;
    progressDetail.textContent = "Run an audit to see live step progress here.";
    return;
  }

  progressLabel.textContent = progress.currentStepLabel || "Audit in progress";
  progressCount.textContent =
    status === "completed"
      ? `${progress.totalSteps} / ${progress.totalSteps} done`
      : `Step ${Math.min(progress.stepIndex || 1, progress.totalSteps || 1)} of ${progress.totalSteps || 1}`;
  progressFill.style.width = `${clampPercent(progress.percent)}%`;
  progressSteps.innerHTML = (progress.steps || [])
    .map(
      (step) =>
        `<span class="step-chip ${escapeHtml(step.state || "upcoming")}">${escapeHtml(
          step.label,
        )}</span>`,
    )
    .join("");
  progressDetail.textContent =
    detailText || progress.detail || (status === "completed" ? "Audit complete." : "");
}

function renderRoutingHint() {
  const model = sanitizeOpenRouterModel(modelInput.value);
  const provider = normalizeProviderPreference(providerInput.value);
  const providerSort = normalizeProviderSort(providerSortInput.value);
  const providerLabel =
    provider === "arcee-ai" || (provider === DEFAULT_OPENROUTER_PROVIDER && model.startsWith("arcee-ai/"))
      ? "Arcee AI only"
      : provider === "auto"
        ? "OpenRouter auto"
        : "OpenRouter auto";
  const sortLabel =
    OPENROUTER_PROVIDER_SORT_OPTIONS.find((option) => option.value === providerSort)?.label ||
    "Fastest First";

  routingHint.textContent =
    provider === DEFAULT_OPENROUTER_PROVIDER
      ? `Model default will route ${model.startsWith("arcee-ai/") ? "this Arcee model through Arcee AI" : "this model through OpenRouter auto"} with ${sortLabel.toLowerCase()} priority.`
      : `Current route: ${providerLabel} with ${sortLabel.toLowerCase()} priority.`;
}

function setLaunchBusy(isBusy) {
  viewState.launchBusy = isBusy;
  updateAuditControls();
}

function setCopyBusy(isBusy) {
  viewState.copyBusy = isBusy;
  updateAuditControls();
}

function updateAuditControls() {
  scanCurrentButton.disabled = viewState.launchBusy || viewState.auditRunning;
  scanUrlButton.disabled = viewState.launchBusy || viewState.auditRunning;
  openSidepanelButton.disabled = viewState.launchBusy || viewState.copyBusy;
  copyAgentBriefButton.disabled =
    viewState.launchBusy ||
    viewState.copyBusy ||
    viewState.auditRunning ||
    !viewState.lastReport;
}

function updateLlmStatus(enabled) {
  llmStatus.textContent = enabled ? "Configured" : "Not configured";
  llmStatus.classList.toggle("off", !enabled);
}

async function ensureSidePanelOpen() {
  const [activeTab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });

  if (!activeTab?.id || typeof activeTab.windowId !== "number") {
    throw new Error("Could not determine the active browser tab.");
  }

  await chrome.sidePanel.setOptions({
    tabId: activeTab.id,
    path: SIDE_PANEL_PATH,
    enabled: true,
  });

  await chrome.sidePanel.open({ windowId: activeTab.windowId });
}

function renderAiHandoff(report) {
  viewState.lastReport = report;
  updateAuditControls();

  if (!report) {
    aiHandoffPill.textContent = "No report yet";
    aiHandoffPill.className = "status-pill idle";
    aiHandoffHelp.textContent =
      "Run an audit first, then paste the copied brief into a coding agent that has the target repo open.";
    return;
  }

  const findingCount = report.summary?.totalFindings || 0;
  const pageCount = 1 + (report.summary?.crawledPageCount || 0);
  aiHandoffPill.textContent = "Ready";
  aiHandoffPill.className = "status-pill completed";
  aiHandoffHelp.textContent = `The copied brief will include ${findingCount} finding${findingCount === 1 ? "" : "s"} across ${pageCount} scanned page${pageCount === 1 ? "" : "s"}.`;
}

async function copyAgentBrief() {
  if (!viewState.lastReport) {
    statusText.textContent = "Run an audit first so the agent brief has evidence to work from.";
    return;
  }

  setCopyBusy(true);
  try {
    const brief = buildAgentBrief(viewState.lastReport);
    await copyTextToClipboard(brief);
    statusText.textContent =
      "AI remediation brief copied. Paste it into your coding agent with the target repo open.";
    aiHandoffPill.textContent = "Copied";
    aiHandoffPill.className = "status-pill completed";
  } catch (error) {
    statusText.textContent =
      error instanceof Error ? error.message : "Could not copy the AI remediation brief.";
  } finally {
    setCopyBusy(false);
  }
}

function buildAgentBrief(report) {
  const targetUrl = report.target?.url || report.mainPage?.url || "the audited target";
  const totalFindings = report.summary?.totalFindings || 0;
  const groupedCount = report.summary?.groupCount || 0;
  const crawledCount = report.summary?.crawledPageCount || 0;
  const attackSurface = Array.isArray(report.attackSurface) && report.attackSurface.length
    ? report.attackSurface.join(", ")
    : "Not specified";
  const limitations = Array.isArray(report.limitations) && report.limitations.length
    ? report.limitations.slice(0, 6).map((item) => `- ${item}`).join("\n")
    : "- No additional limitations were captured.";

  return `Use $web-security-audit.

Goal:
Turn the attached browser audit into a fuller code-backed security review and implement the highest-value fixes that can be confirmed safely.

Required workflow:
1. Read the full audit JSON first.
2. Correlate each reported issue with the responsible code path.
3. Separate confirmed vulnerabilities from weaker browser heuristics.
4. Prioritize findings by severity, exploitability, and user impact.
5. Implement the smallest safe fixes for confirmed issues.
6. Validate with tests or lightweight checks.

Required output:
- findings first, ordered by severity
- affected files or routes for each finding
- runtime evidence and code evidence
- fixes made
- what was verified
- what still needs manual validation

Audit context:
- Target URL: ${targetUrl}
- Total findings: ${totalFindings}
- Grouped issue clusters: ${groupedCount}
- Extra pages crawled: ${crawledCount}
- Attack surface tags: ${attackSurface}
- Top limitations:
${limitations}

Important constraints:
- Stay defensive only. Do not provide exploit payloads or intrusive steps.
- Treat browser heuristics as leads that must be confirmed in code.
- If a finding cannot be confirmed, explain why it was downgraded.
- If the audit ran in current-page mode, do not assume linked pages were crawled unless the report says they were.

Audit report JSON:
\`\`\`json
${JSON.stringify(report, null, 2)}
\`\`\`
`;
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "true");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "0";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.focus();
  textarea.select();

  const didCopy = document.execCommand("copy");
  textarea.remove();

  if (!didCopy) {
    throw new Error("Could not copy the AI remediation brief.");
  }
}

function clampPercent(value) {
  return Math.max(0, Math.min(100, Number(value) || 0));
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
