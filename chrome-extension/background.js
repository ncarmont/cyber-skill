import {
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_OPENROUTER_PROVIDER,
  DEFAULT_OPENROUTER_PROVIDER_SORT,
  normalizeProviderPreference,
  normalizeProviderSort,
  resolveProviderRouting,
  sanitizeOpenRouterModel,
} from "./openrouter-config.js";

const MAX_CRAWL_PAGES = 3;
const HTML_EXCERPT_LIMIT = 12000;
const TEXT_EXCERPT_LIMIT = 4000;
const SIDE_PANEL_PATH = "sidepanel.html";
const DESTRUCTIVE_PATH_PATTERN =
  /(logout|signout|delete|remove|destroy|unsubscribe|checkout|billing|payment|cancel|disable|drop|truncate)/i;
const CATEGORY_LABELS = {
  headers: "Header Hardening",
  xss: "Script Injection Risks",
  csrf: "Request Forgery Risks",
  transport: "Transport Security",
  forms: "Form Handling",
  navigation: "Navigation Safety",
  embedding: "Embedded Content",
  "llm-analysis": "LLM Review",
};
const SEVERITY_ORDER = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};
const AUDIT_STEP_KEYS = {
  prepare: "prepare",
  panel: "panel",
  main: "main",
  crawl: "crawl",
  llm: "llm",
  finalize: "finalize",
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "RUN_AUDIT") {
    runAudit(message).catch((error) => {
      console.error("Audit failed", error);
    });
    sendResponse({ ok: true, started: true });
    return false;
  }

  if (message?.type === "GET_LAST_REPORT") {
    chrome.storage.local
      .get(["lastReport"])
      .then(({ lastReport }) => sendResponse({ ok: true, report: lastReport ?? null }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    return true;
  }

  if (message?.type === "GET_AUDIT_STATE") {
    chrome.storage.local
      .get(["auditState"])
      .then(({ auditState }) => sendResponse({ ok: true, auditState: auditState ?? null }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    return true;
  }

  if (message?.type === "OPEN_SIDE_PANEL") {
    openSidePanelForCurrentTab()
      .then(() => sendResponse({ ok: true }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    return true;
  }

  return false;
});

async function runAudit(message) {
  const settings = await getSettings();
  const target = await resolveTarget(message);
  const startedAt = new Date().toISOString();
  const auditSteps = buildAuditSteps(target, settings);

  await chrome.storage.local.set({
    lastReport: null,
    auditState: null,
  });
  await setRunningAuditState({
    startedAt,
    target,
    auditSteps,
    stepKey: AUDIT_STEP_KEYS.prepare,
    message:
      target.mode === "current"
        ? "Preparing a live audit for the current tab."
        : "Preparing the requested URL audit and report stream.",
    detail:
      target.mode === "current"
        ? "This mode stays on the current tab and does not open extra crawl tabs."
        : "A new tab will open for the requested URL, then the report will stream into the side panel.",
  });

  await setRunningAuditState({
    startedAt,
    target,
    auditSteps,
    stepKey: AUDIT_STEP_KEYS.panel,
    message: "Opening the audit side panel.",
    detail: "The side panel stays attached to the audited tab while results are collected.",
  });
  await openAuditPanel(target);

  try {
    await setRunningAuditState({
      startedAt,
      target,
      auditSteps,
      stepKey: AUDIT_STEP_KEYS.main,
      message:
        target.mode === "current"
          ? "Inspecting the live DOM and headers on the current page."
          : "Inspecting the opened target page and its response headers.",
      detail:
        target.mode === "current"
          ? "Running the dynamic pass directly in the active tab."
          : "Collecting the initial page snapshot from the opened tab.",
    });
    const mainPage = await auditUrl(target.url, {
      reuseExistingTabId: target.tabId,
    });
    let crawledPages = [];

    if (auditSteps.some((step) => step.key === AUDIT_STEP_KEYS.crawl)) {
      await setRunningAuditState({
        startedAt,
        target,
        auditSteps,
        stepKey: AUDIT_STEP_KEYS.crawl,
        message: "Checking a few safe same-origin pages in background tabs.",
        detail: "Only non-destructive same-origin links are included in this shallow crawl.",
      });
      crawledPages = await crawlSameOriginPages(mainPage, {
        onProgress: async ({ detail }) => {
          await setRunningAuditState({
            startedAt,
            target,
            auditSteps,
            stepKey: AUDIT_STEP_KEYS.crawl,
            message: "Checking a few safe same-origin pages in background tabs.",
            detail,
          });
        },
      });
    }

    const llmAnalysis = settings.openRouterApiKey
      ? await (async () => {
          await setRunningAuditState({
            startedAt,
            target,
            auditSteps,
            stepKey: AUDIT_STEP_KEYS.llm,
            message: "Sending captured evidence to OpenRouter for a second-pass review.",
            detail: `Using ${settings.openRouterModel} via ${settings.openRouterResolvedProvider}.`,
          });
          return runOpenRouterAnalysis({
            settings,
            targetUrl: target.url,
            mainPage,
            crawledPages,
          });
        })()
      : null;

    await setRunningAuditState({
      startedAt,
      target,
      auditSteps,
      stepKey: AUDIT_STEP_KEYS.finalize,
      message: "Grouping findings and finalizing the report.",
      detail: "Building grouped findings, summaries, and download-ready JSON.",
    });

    const report = buildReport({
      startedAt,
      target,
      settings,
      mainPage,
      crawledPages,
      llmAnalysis,
    });

    await chrome.storage.local.set({
      lastReport: report,
      auditState: {
        status: "completed",
        startedAt: report.auditLifecycle.startedAt,
        completedAt: report.auditLifecycle.completedAt,
        target,
        summary: report.summary,
        message: "Audit finished. Review grouped findings in the side panel.",
        detail:
          target.mode === "current"
            ? "Current-page mode stayed on the active tab."
            : `Completed a shallow same-origin crawl across ${report.summary.crawledPageCount} extra page${report.summary.crawledPageCount === 1 ? "" : "s"}.`,
        progress: buildCompletedProgress(auditSteps),
      },
    });

    return report;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    const { auditState } = await chrome.storage.local.get(["auditState"]);
    await setAuditState({
      status: "error",
      target,
      completedAt: new Date().toISOString(),
      error: errorMessage,
      message: "The audit failed. Check the error details below.",
      progress: buildErrorProgress(auditSteps, auditState?.progress || null),
    });
    throw error;
  }
}

async function getSettings() {
  const stored = await chrome.storage.local.get([
    "openRouterApiKey",
    "openRouterModel",
    "openRouterProvider",
    "openRouterProviderSort",
  ]);
  const openRouterModel = sanitizeOpenRouterModel(stored.openRouterModel);
  const openRouterProvider = normalizeProviderPreference(stored.openRouterProvider);
  const openRouterProviderSort = normalizeProviderSort(stored.openRouterProviderSort);
  const routing = resolveProviderRouting(
    openRouterModel,
    openRouterProvider,
    openRouterProviderSort,
  );

  return {
    openRouterApiKey: (stored.openRouterApiKey || "").trim(),
    openRouterModel,
    openRouterProvider,
    openRouterProviderSort,
    openRouterResolvedProvider: routing.providerLabel,
  };
}

async function setAuditState(patch) {
  const { auditState } = await chrome.storage.local.get(["auditState"]);
  await chrome.storage.local.set({
    auditState: {
      ...(auditState || {}),
      ...patch,
    },
  });
}

async function setRunningAuditState({
  startedAt,
  target,
  auditSteps,
  stepKey,
  message,
  detail = "",
}) {
  await setAuditState({
    status: "running",
    startedAt,
    target,
    message,
    detail,
    progress: buildRunningProgress(auditSteps, stepKey, detail),
  });
}

function buildAuditSteps(target, settings) {
  const steps = [
    {
      key: AUDIT_STEP_KEYS.prepare,
      label: target.mode === "current" ? "Prepare Live Tab" : "Prepare Target",
    },
    {
      key: AUDIT_STEP_KEYS.panel,
      label: "Open Side Panel",
    },
    {
      key: AUDIT_STEP_KEYS.main,
      label: target.mode === "current" ? "Inspect Current Page" : "Inspect Main Page",
    },
  ];

  if (target.mode !== "current") {
    steps.push({
      key: AUDIT_STEP_KEYS.crawl,
      label: "Shallow Link Crawl",
    });
  }

  if (settings.openRouterApiKey) {
    steps.push({
      key: AUDIT_STEP_KEYS.llm,
      label: "OpenRouter Review",
    });
  }

  steps.push({
    key: AUDIT_STEP_KEYS.finalize,
    label: "Finalize Report",
  });

  return steps;
}

function buildRunningProgress(auditSteps, stepKey, detail) {
  const currentIndex = auditSteps.findIndex((step) => step.key === stepKey);
  const safeIndex = currentIndex >= 0 ? currentIndex : 0;
  const totalSteps = auditSteps.length || 1;
  const percent = Math.min(
    96,
    Math.max(6, Math.round(((safeIndex + 0.5) / totalSteps) * 100)),
  );

  return {
    currentStepKey: auditSteps[safeIndex]?.key || stepKey,
    currentStepLabel: auditSteps[safeIndex]?.label || "In Progress",
    stepIndex: safeIndex + 1,
    completedSteps: safeIndex,
    totalSteps,
    percent,
    detail,
    steps: auditSteps.map((step, index) => ({
      key: step.key,
      label: step.label,
      state: index < safeIndex ? "completed" : index === safeIndex ? "current" : "upcoming",
    })),
  };
}

function buildCompletedProgress(auditSteps) {
  return {
    currentStepKey: auditSteps[auditSteps.length - 1]?.key || AUDIT_STEP_KEYS.finalize,
    currentStepLabel: auditSteps[auditSteps.length - 1]?.label || "Finalize Report",
    stepIndex: auditSteps.length,
    completedSteps: auditSteps.length,
    totalSteps: auditSteps.length,
    percent: 100,
    detail: "Every planned audit step completed.",
    steps: auditSteps.map((step) => ({
      key: step.key,
      label: step.label,
      state: "completed",
    })),
  };
}

function buildErrorProgress(auditSteps, previousProgress) {
  const failedStepKey = previousProgress?.currentStepKey || auditSteps[0]?.key || "";
  const failedStepLabel = previousProgress?.currentStepLabel || "Audit Failed";
  const failedIndex = Math.max(
    0,
    auditSteps.findIndex((step) => step.key === failedStepKey),
  );

  return {
    currentStepKey: failedStepKey,
    currentStepLabel: failedStepLabel,
    stepIndex: failedIndex + 1,
    completedSteps: failedIndex,
    totalSteps: auditSteps.length,
    percent: Math.max(
      8,
      auditSteps.length ? Math.round(((failedIndex + 0.25) / auditSteps.length) * 100) : 0,
    ),
    detail: "The audit stopped before the report could be finalized.",
    steps: auditSteps.map((step) => ({
      key: step.key,
      label: step.label,
      state:
        step.key === failedStepKey
          ? "current"
          : auditSteps.findIndex((candidate) => candidate.key === step.key) < failedIndex
            ? "completed"
            : "upcoming",
    })),
  };
}

async function resolveTarget(message) {
  if (message.mode === "current") {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });

    if (!tab?.id || !tab.url || typeof tab.windowId !== "number") {
      throw new Error("Could not determine the active browser tab.");
    }

    const parsed = normalizeHttpUrl(tab.url);
    return {
      mode: "current",
      url: parsed,
      tabId: tab.id,
      windowId: tab.windowId,
    };
  }

  if (message.mode === "url") {
    const url = normalizeHttpUrl(message.url);
    const [activeTab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    const tab = await chrome.tabs.create({
      url,
      active: true,
      ...(typeof activeTab?.windowId === "number" ? { windowId: activeTab.windowId } : {}),
    });

    if (!tab?.id || typeof tab.windowId !== "number") {
      throw new Error("Could not open the requested URL in a new tab.");
    }

    await chrome.windows.update(tab.windowId, { focused: true });

    return {
      mode: "url",
      url,
      tabId: tab.id,
      windowId: tab.windowId,
    };
  }

  throw new Error("Unknown audit mode.");
}

function normalizeHttpUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") {
    throw new Error("A URL is required.");
  }

  const candidate = rawUrl.match(/^[a-z]+:\/\//i) ? rawUrl : `https://${rawUrl}`;
  const url = new URL(candidate);

  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error("Only http:// and https:// pages can be audited.");
  }

  return url.toString();
}

async function openSidePanelForCurrentTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true,
  });

  if (!tab?.id || typeof tab.windowId !== "number") {
    throw new Error("Could not open the side panel for the active tab.");
  }

  await openAuditPanel({
    tabId: tab.id,
    windowId: tab.windowId,
  });
}

async function openAuditPanel(target) {
  await chrome.sidePanel.setOptions({
    tabId: target.tabId,
    path: SIDE_PANEL_PATH,
    enabled: true,
  });

  try {
    if (typeof target.windowId === "number") {
      await chrome.sidePanel.open({ windowId: target.windowId });
      return;
    }

    await chrome.sidePanel.open({ tabId: target.tabId });
  } catch (error) {
    console.warn("Could not auto-open the side panel.", error);
  }
}

async function auditUrl(url, options = {}) {
  const reuseExistingTabId = options.reuseExistingTabId ?? null;
  let tabId = reuseExistingTabId;
  let createdTabId = null;

  try {
    if (tabId) {
      await waitForTabReady(tabId);
    } else {
      const tab = await chrome.tabs.create({
        url,
        active: false,
      });
      tabId = tab.id;
      createdTabId = tab.id;
      await waitForTabReady(tabId);
    }

    const [domResult, headerResult] = await Promise.all([
      runDomAudit(tabId),
      inspectHeaders(url),
    ]);

    const mergedFindings = sortFindings([
      ...domResult.findings,
      ...headerResult.findings,
    ]);

    return {
      url: domResult.url,
      title: domResult.title,
      scannedAt: new Date().toISOString(),
      findings: mergedFindings,
      summary: domResult.summary,
      artifacts: domResult.artifacts,
      headers: headerResult.headers,
      limitations: [...domResult.limitations, ...headerResult.limitations],
    };
  } finally {
    if (createdTabId) {
      await chrome.tabs.remove(createdTabId).catch(() => undefined);
    }
  }
}

async function waitForTabReady(tabId) {
  const timeoutAt = Date.now() + 20000;

  while (Date.now() < timeoutAt) {
    const existing = await chrome.tabs.get(tabId).catch(() => null);
    if (existing?.status === "complete") {
      await sleep(700);
      return;
    }

    await sleep(250);
  }

  throw new Error("Timed out waiting for the page to finish loading.");
}

async function runDomAudit(tabId) {
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      func: pageAuditRunner,
      args: [
        {
          htmlLimit: HTML_EXCERPT_LIMIT,
          textLimit: TEXT_EXCERPT_LIMIT,
          linkLimit: 80,
        },
      ],
    });

    return result;
  } catch (error) {
    throw new Error(
      `Could not inspect the page DOM. The site may be a restricted browser page or block script injection. ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function inspectHeaders(url) {
  const findings = [];
  const limitations = [];

  try {
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
      cache: "no-store",
      credentials: "omit",
    });

    const headers = {};
    for (const [name, value] of response.headers.entries()) {
      headers[name.toLowerCase()] = value;
    }

    if (!headers["content-security-policy"]) {
      findings.push(
        createFinding({
          source: "static",
          severity: "medium",
          category: "headers",
          title: "Missing Content-Security-Policy header",
          description:
            "The HTTP response does not expose a Content-Security-Policy header, which weakens client-side XSS mitigation.",
          recommendation:
            "Define a restrictive Content-Security-Policy header and avoid relying on inline scripts where possible.",
          evidence: url,
        }),
      );
    }

    if (
      !headers["x-frame-options"] &&
      !(headers["content-security-policy"] || "").includes("frame-ancestors")
    ) {
      findings.push(
        createFinding({
          source: "static",
          severity: "medium",
          category: "headers",
          title: "Missing anti-clickjacking protection",
          description:
            "Neither X-Frame-Options nor a frame-ancestors directive was detected.",
          recommendation:
            "Send X-Frame-Options: DENY or SAMEORIGIN, or define frame-ancestors in Content-Security-Policy.",
          evidence: url,
        }),
      );
    }

    if (!headers["referrer-policy"]) {
      findings.push(
        createFinding({
          source: "static",
          severity: "low",
          category: "headers",
          title: "Missing Referrer-Policy header",
          description:
            "The response does not specify how much referrer data browsers should leak to downstream requests.",
          recommendation:
            "Set a conservative Referrer-Policy such as strict-origin-when-cross-origin or no-referrer.",
          evidence: url,
        }),
      );
    }

    if (!headers["permissions-policy"]) {
      findings.push(
        createFinding({
          source: "static",
          severity: "low",
          category: "headers",
          title: "Missing Permissions-Policy header",
          description:
            "The page does not declare a Permissions-Policy to narrow browser feature exposure.",
          recommendation:
            "Send a Permissions-Policy header that disables unused browser capabilities.",
          evidence: url,
        }),
      );
    }

    if (url.startsWith("https://") && !headers["strict-transport-security"]) {
      findings.push(
        createFinding({
          source: "static",
          severity: "medium",
          category: "headers",
          title: "Missing Strict-Transport-Security header",
          description:
            "HTTPS is enabled, but HSTS was not detected, so browsers may still accept insecure downgrade attempts.",
          recommendation:
            "Enable Strict-Transport-Security with an appropriate max-age once HTTPS is stable across the project.",
          evidence: url,
        }),
      );
    }

    if (headers.server || headers["x-powered-by"]) {
      findings.push(
        createFinding({
          source: "static",
          severity: "low",
          category: "headers",
          title: "Technology disclosure in response headers",
          description:
            "The response exposes implementation details through Server or X-Powered-By headers.",
          recommendation:
            "Remove or normalize technology-identifying headers in production.",
          evidence: [headers.server, headers["x-powered-by"]].filter(Boolean).join(" | "),
        }),
      );
    }

    return {
      headers: {
        status: response.status,
        inspected: pickHeaders(headers, [
          "content-security-policy",
          "x-frame-options",
          "referrer-policy",
          "permissions-policy",
          "strict-transport-security",
          "server",
          "x-powered-by",
        ]),
      },
      findings,
      limitations,
    };
  } catch (error) {
    limitations.push(
      `Header inspection failed for ${url}: ${error instanceof Error ? error.message : String(error)}`,
    );

    return {
      headers: {
        status: null,
        inspected: {},
      },
      findings,
      limitations,
    };
  }
}

async function crawlSameOriginPages(mainPage, options = {}) {
  const baseUrl = new URL(mainPage.url);
  const seen = new Set([stripHash(mainPage.url)]);
  const candidates = [];

  for (const link of mainPage.artifacts.links) {
    if (!link.sameOrigin) {
      continue;
    }

    const normalized = stripHash(link.href);
    if (seen.has(normalized) || DESTRUCTIVE_PATH_PATTERN.test(normalized)) {
      continue;
    }

    const parsed = new URL(normalized);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.origin !== baseUrl.origin) {
      continue;
    }

    candidates.push(normalized);
    seen.add(normalized);

    if (candidates.length >= MAX_CRAWL_PAGES) {
      break;
    }
  }

  const pages = [];
  if (typeof options.onProgress === "function") {
    await options.onProgress({
      detail:
        candidates.length > 0
          ? `Queued ${candidates.length} safe same-origin page${candidates.length === 1 ? "" : "s"} for the shallow crawl.`
          : "No safe same-origin links qualified for the shallow crawl.",
    });
  }

  let scannedCount = 0;
  for (const candidate of candidates) {
    scannedCount += 1;
    if (typeof options.onProgress === "function") {
      await options.onProgress({
        detail: `Scanning related page ${scannedCount} of ${candidates.length}: ${candidate}`,
      });
    }
    try {
      const page = await auditUrl(candidate);
      pages.push(page);
    } catch (error) {
      pages.push({
        url: candidate,
        title: candidate,
        scannedAt: new Date().toISOString(),
        findings: [],
        summary: {},
        artifacts: {
          links: [],
          forms: [],
          htmlExcerpt: "",
          textExcerpt: "",
          resourceCounts: {},
          dangerousInlinePatterns: [],
        },
        headers: {
          status: null,
          inspected: {},
        },
        limitations: [
          `Dynamic crawl failed: ${error instanceof Error ? error.message : String(error)}`,
        ],
      });
    }
  }

  return pages;
}

async function runOpenRouterAnalysis({ settings, targetUrl, mainPage, crawledPages }) {
  const providerRouting = resolveProviderRouting(
    settings.openRouterModel,
    settings.openRouterProvider,
    settings.openRouterProviderSort,
  );
  const context = {
    target_url: targetUrl,
    primary_page: prunePageForLlm(mainPage),
    crawled_pages: crawledPages.map(prunePageForLlm),
  };

  const body = {
    model: settings.openRouterModel || DEFAULT_OPENROUTER_MODEL,
    provider: providerRouting.request,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content:
          "You are a defensive web application security reviewer. Analyze browser-captured page summaries, DOM issues, and response-header findings to identify plausible vulnerabilities and concrete mitigations. Do not provide exploit payloads, intrusion steps, or instructions for attacking third-party systems. If evidence is weak, say so clearly. Return strict JSON only.",
      },
      {
        role: "user",
        content: `${JSON.stringify(
          context,
          null,
          2,
        )}\n\nReturn JSON with keys: summary (string), additional_findings (array of objects with title, severity, reasoning, recommendation, evidence_urls), attack_surface (array of strings), limitations (array of strings). Severity must be one of low, medium, high, critical.`,
      },
    ],
  };

  try {
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.openRouterApiKey}`,
        "X-Title": "Personal Web Security Auditor",
      },
      body: JSON.stringify(body),
    });

    if (!response.ok) {
      throw new Error(`OpenRouter returned ${response.status}`);
    }

    const payload = await response.json();
    const rawContent =
      payload?.choices?.[0]?.message?.content || payload?.choices?.[0]?.text || "";
    const parsed = parseJsonResponse(rawContent);

    return {
      model: body.model,
      provider: providerRouting.providerLabel,
      providerRouting: body.provider,
      rawContent,
      parsed,
      error: null,
    };
  } catch (error) {
    return {
      model: body.model,
      provider: providerRouting.providerLabel,
      providerRouting: body.provider,
      rawContent: "",
      parsed: null,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function buildReport({ startedAt, target, settings, mainPage, crawledPages, llmAnalysis }) {
  const allStaticFindings = [
    ...mainPage.findings,
    ...crawledPages.flatMap((page) => page.findings),
  ];

  const llmFindings = (llmAnalysis?.parsed?.additional_findings || []).map((finding) =>
    createFinding({
      source: "llm",
      severity: normalizeSeverity(finding.severity),
      category: "llm-analysis",
      title: finding.title || "Additional LLM finding",
      description:
        finding.reasoning ||
        "The LLM flagged an additional issue based on the collected evidence.",
      recommendation: finding.recommendation || "Review the evidence and harden the affected area.",
      evidence: (finding.evidence_urls || []).join(", "),
    }),
  );

  const allFindings = sortFindings([...allStaticFindings, ...llmFindings]);
  const groupedFindings = buildFindingGroups(allFindings);
  const countsBySeverity = countBySeverity(allFindings);

  return {
    target,
    scannedAt: new Date().toISOString(),
    auditLifecycle: {
      startedAt,
      completedAt: new Date().toISOString(),
    },
    settings: {
      llmEnabled: Boolean(settings.openRouterApiKey),
      openRouterModel: settings.openRouterModel || DEFAULT_OPENROUTER_MODEL,
      openRouterProvider: settings.openRouterProvider || DEFAULT_OPENROUTER_PROVIDER,
      openRouterProviderSort:
        settings.openRouterProviderSort || DEFAULT_OPENROUTER_PROVIDER_SORT,
      openRouterResolvedProvider: settings.openRouterResolvedProvider,
    },
    summary: {
      totalFindings: allFindings.length,
      groupCount: groupedFindings.length,
      countsBySeverity,
      crawledPageCount: crawledPages.length,
    },
    mainPage,
    crawledPages,
    llmAnalysis,
    findings: allFindings,
    groupedFindings,
    limitations: [
      target.mode === "current"
        ? "Dynamic testing stayed on the active tab only. Current-page mode intentionally avoids opening extra crawl tabs and does not follow linked pages."
        : "Dynamic testing is intentionally shallow: it executes pages in a live browser context and follows a small set of same-origin links, but it does not submit forms or attempt exploit payloads.",
      "Header inspection uses an unauthenticated fetch from the extension context, so private pages and authenticated variants may differ from what was observed.",
      ...mainPage.limitations,
      ...crawledPages.flatMap((page) => page.limitations || []),
      ...(llmAnalysis?.parsed?.limitations || []),
      ...(llmAnalysis?.error ? [`OpenRouter analysis failed: ${llmAnalysis.error}`] : []),
    ],
    attackSurface: llmAnalysis?.parsed?.attack_surface || [],
  };
}

function buildFindingGroups(findings) {
  const groups = new Map();

  for (const finding of findings) {
    const groupKey = finding.category || "other";
    if (!groups.has(groupKey)) {
      groups.set(groupKey, {
        category: groupKey,
        label: CATEGORY_LABELS[groupKey] || titleCase(groupKey.replaceAll("-", " ")),
        severity: finding.severity,
        count: 0,
        items: new Map(),
      });
    }

    const group = groups.get(groupKey);
    group.count += 1;
    if (compareSeverity(finding.severity, group.severity) < 0) {
      group.severity = finding.severity;
    }

    const itemKey = `${finding.title}|${finding.recommendation}`;
    if (!group.items.has(itemKey)) {
      group.items.set(itemKey, {
        title: finding.title,
        severity: finding.severity,
        occurrences: 0,
        description: finding.description,
        recommendation: finding.recommendation,
        sources: new Set(),
        evidence: new Set(),
      });
    }

    const item = group.items.get(itemKey);
    item.occurrences += 1;
    if (compareSeverity(finding.severity, item.severity) < 0) {
      item.severity = finding.severity;
    }
    item.sources.add(finding.source);
    if (finding.evidence) {
      item.evidence.add(finding.evidence);
    }
  }

  return Array.from(groups.values())
    .map((group) => ({
      category: group.category,
      label: group.label,
      severity: group.severity,
      count: group.count,
      items: Array.from(group.items.values())
        .map((item) => ({
          title: item.title,
          severity: item.severity,
          occurrences: item.occurrences,
          description: item.description,
          recommendation: item.recommendation,
          sources: Array.from(item.sources.values()),
          evidence: Array.from(item.evidence.values()).slice(0, 4),
        }))
        .sort((left, right) => {
          const severityDelta = compareSeverity(left.severity, right.severity);
          if (severityDelta !== 0) {
            return severityDelta;
          }
          return right.occurrences - left.occurrences;
        }),
    }))
    .sort((left, right) => {
      const severityDelta = compareSeverity(left.severity, right.severity);
      if (severityDelta !== 0) {
        return severityDelta;
      }
      return right.count - left.count;
    });
}

function prunePageForLlm(page) {
  return {
    url: page.url,
    title: page.title,
    findings: page.findings.slice(0, 12),
    summary: page.summary,
    headers: page.headers,
    artifacts: {
      forms: page.artifacts.forms.slice(0, 10),
      links: page.artifacts.links.slice(0, 20),
      dangerousInlinePatterns: page.artifacts.dangerousInlinePatterns.slice(0, 12),
      htmlExcerpt: page.artifacts.htmlExcerpt.slice(0, 10000),
      textExcerpt: page.artifacts.textExcerpt.slice(0, 2500),
    },
  };
}

function parseJsonResponse(rawContent) {
  const trimmed = String(rawContent || "").trim();
  const withoutFences = trimmed
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "");

  const firstBrace = withoutFences.indexOf("{");
  const lastBrace = withoutFences.lastIndexOf("}");
  const candidate =
    firstBrace >= 0 && lastBrace > firstBrace
      ? withoutFences.slice(firstBrace, lastBrace + 1)
      : withoutFences;

  return JSON.parse(candidate);
}

function pickHeaders(headers, names) {
  return names.reduce((accumulator, name) => {
    if (headers[name]) {
      accumulator[name] = headers[name];
    }
    return accumulator;
  }, {});
}

function createFinding({
  source,
  severity,
  category,
  title,
  description,
  recommendation,
  evidence,
}) {
  return {
    source,
    severity: normalizeSeverity(severity),
    category,
    title,
    description,
    recommendation,
    evidence,
  };
}

function sortFindings(findings) {
  return [...findings].sort((left, right) => {
    const severityDelta = compareSeverity(left.severity, right.severity);
    if (severityDelta !== 0) {
      return severityDelta;
    }

    return left.title.localeCompare(right.title);
  });
}

function compareSeverity(left, right) {
  return SEVERITY_ORDER[normalizeSeverity(left)] - SEVERITY_ORDER[normalizeSeverity(right)];
}

function countBySeverity(findings) {
  const counts = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };

  for (const finding of findings) {
    counts[normalizeSeverity(finding.severity)] += 1;
  }

  return counts;
}

function normalizeSeverity(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (["critical", "high", "medium", "low"].includes(normalized)) {
    return normalized;
  }

  return "medium";
}

function titleCase(value) {
  return value.replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function stripHash(url) {
  const parsed = new URL(url);
  parsed.hash = "";
  return parsed.toString();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function pageAuditRunner(config) {
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  await wait(900);

  const findings = [];
  const limitations = [];
  const seenKeys = new Set();

  function addFinding(partial) {
    const key = `${partial.title}|${partial.evidence}`;
    if (seenKeys.has(key)) {
      return;
    }

    seenKeys.add(key);
    findings.push({
      source: "dynamic",
      severity: partial.severity,
      category: partial.category,
      title: partial.title,
      description: partial.description,
      recommendation: partial.recommendation,
      evidence: partial.evidence,
    });
  }

  const pageUrl = window.location.href;
  const pageOrigin = window.location.origin;
  const pageProtocol = window.location.protocol;
  const allLinks = Array.from(document.querySelectorAll("a[href]"));
  const allForms = Array.from(document.forms || []);
  const iframes = Array.from(document.querySelectorAll("iframe"));
  const scripts = Array.from(document.scripts || []);

  if (pageProtocol === "http:") {
    addFinding({
      severity: "high",
      category: "transport",
      title: "Page loaded over HTTP",
      description:
        "The audited page is using insecure transport, which exposes the session and content to interception or modification.",
      recommendation:
        "Serve the application over HTTPS everywhere and redirect plain HTTP to HTTPS.",
      evidence: pageUrl,
    });
  }

  const mixedResources = Array.from(
    document.querySelectorAll(
      "script[src], link[href], img[src], iframe[src], source[src], audio[src], video[src]",
    ),
  )
    .map((node) => node.getAttribute("src") || node.getAttribute("href") || "")
    .filter(Boolean)
    .map((raw) => {
      try {
        return new URL(raw, pageUrl).toString();
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .filter((resourceUrl) => pageProtocol === "https:" && resourceUrl.startsWith("http:"));

  if (mixedResources.length > 0) {
    addFinding({
      severity: "high",
      category: "transport",
      title: "Mixed-content resources detected",
      description:
        "The page loads one or more HTTP resources from an HTTPS context, which weakens transport security and may allow injection.",
      recommendation:
        "Serve every script, stylesheet, image, frame, and media asset over HTTPS.",
      evidence: mixedResources.slice(0, 5).join(", "),
    });
  }

  const blankLinksWithoutRel = allLinks.filter((link) => {
    if (link.target !== "_blank") {
      return false;
    }

    const rel = (link.getAttribute("rel") || "").toLowerCase();
    return !rel.includes("noopener") && !rel.includes("noreferrer");
  });

  if (blankLinksWithoutRel.length > 0) {
    addFinding({
      severity: "medium",
      category: "navigation",
      title: "Links open new tabs without rel=noopener",
      description:
        "Opening a link in a new tab without rel=noopener or noreferrer can expose the source window to tabnabbing.",
      recommendation:
        "Add rel=\"noopener noreferrer\" to external links opened with target=\"_blank\".",
      evidence: blankLinksWithoutRel
        .slice(0, 5)
        .map((link) => link.href)
        .join(", "),
    });
  }

  const javascriptLinks = allLinks.filter((link) =>
    String(link.getAttribute("href") || "")
      .trim()
      .toLowerCase()
      .startsWith("javascript:"),
  );

  if (javascriptLinks.length > 0) {
    addFinding({
      severity: "medium",
      category: "xss",
      title: "javascript: URLs detected",
      description:
        "javascript: URLs increase client-side injection risk and make navigation handling harder to secure.",
      recommendation:
        "Replace javascript: URLs with button handlers or safer event wiring.",
      evidence: javascriptLinks
        .slice(0, 5)
        .map((link) => link.outerHTML.slice(0, 180))
        .join(" | "),
    });
  }

  const inlineHandlerElements = Array.from(document.querySelectorAll("*")).filter((node) =>
    node.getAttributeNames().some((name) => name.startsWith("on")),
  );

  if (inlineHandlerElements.length > 0) {
    addFinding({
      severity: "medium",
      category: "xss",
      title: "Inline event handlers detected",
      description:
        "Inline event handler attributes encourage unsafe script patterns and often force weaker CSP settings.",
      recommendation:
        "Move event handlers into external JavaScript modules and tighten the Content-Security-Policy.",
      evidence: `${inlineHandlerElements.length} elements with on* attributes`,
    });
  }

  const crossOriginUnsandboxedIframes = iframes.filter((iframe) => {
    const src = iframe.getAttribute("src");
    if (!src) {
      return false;
    }

    try {
      const resolved = new URL(src, pageUrl);
      return resolved.origin !== pageOrigin && !iframe.hasAttribute("sandbox");
    } catch {
      return false;
    }
  });

  if (crossOriginUnsandboxedIframes.length > 0) {
    addFinding({
      severity: "medium",
      category: "embedding",
      title: "Cross-origin iframes without sandbox",
      description:
        "One or more embedded cross-origin iframes do not declare a sandbox attribute.",
      recommendation:
        "Apply iframe sandbox restrictions unless the embedded content requires broader privileges.",
      evidence: crossOriginUnsandboxedIframes
        .slice(0, 5)
        .map((iframe) => iframe.getAttribute("src"))
        .join(", "),
    });
  }

  const dangerousPatternSpecs = [
    { label: "eval(", pattern: /\beval\s*\(/i },
    { label: "new Function(", pattern: /\bnew Function\s*\(/i },
    { label: "document.write(", pattern: /\bdocument\.write\s*\(/i },
    { label: "innerHTML assignment", pattern: /\.innerHTML\s*=/i },
    { label: "outerHTML assignment", pattern: /\.outerHTML\s*=/i },
  ];

  const dangerousInlinePatterns = [];
  for (const script of scripts) {
    if (script.src) {
      continue;
    }

    const content = script.textContent || "";
    for (const spec of dangerousPatternSpecs) {
      if (spec.pattern.test(content)) {
        dangerousInlinePatterns.push({
          type: spec.label,
          snippet: content.replace(/\s+/g, " ").slice(0, 220),
        });
      }
    }
  }

  if (dangerousInlinePatterns.length > 0) {
    addFinding({
      severity: "high",
      category: "xss",
      title: "Dangerous inline JavaScript patterns detected",
      description:
        "Inline script blocks contain DOM sinks or dynamic evaluation patterns commonly associated with client-side XSS issues.",
      recommendation:
        "Remove dynamic evaluation and unsafe HTML sinks, or guard them with strict sanitization and Trusted Types-compatible patterns.",
      evidence: dangerousInlinePatterns
        .slice(0, 5)
        .map((entry) => `${entry.type}: ${entry.snippet}`)
        .join(" | "),
    });
  }

  const forms = allForms.map((form) => summarizeForm(form, pageUrl));
  const insecureForms = forms.filter(
    (form) => form.hasSensitiveInput && form.actionProtocol === "http:",
  );
  if (insecureForms.length > 0) {
    addFinding({
      severity: "high",
      category: "forms",
      title: "Sensitive form posts over HTTP",
      description:
        "A form handling sensitive data submits to an insecure HTTP endpoint.",
      recommendation:
        "Submit sensitive forms only to HTTPS endpoints.",
      evidence: insecureForms.slice(0, 5).map((form) => form.action).join(", "),
    });
  }

  const postFormsMissingCsrf = forms.filter(
    (form) =>
      form.method === "POST" &&
      form.sameOrigin &&
      !form.likelySearchForm &&
      !form.hasCsrfToken,
  );
  if (postFormsMissingCsrf.length > 0) {
    addFinding({
      severity: "medium",
      category: "csrf",
      title: "POST forms appear to lack CSRF tokens",
      description:
        "Same-origin POST forms were found without any obvious anti-CSRF hidden field.",
      recommendation:
        "Protect state-changing POST forms with synchronizer tokens or an equivalent CSRF defense.",
      evidence: postFormsMissingCsrf.slice(0, 5).map((form) => form.action).join(", "),
    });
  }

  const summarizedLinks = dedupeBy(
    allLinks
      .map((link) => summarizeLink(link, pageUrl))
      .filter((link) => Boolean(link.href))
      .slice(0, config.linkLimit || 80),
    "href",
  );

  const htmlExcerpt = (document.documentElement?.outerHTML || "").slice(
    0,
    config.htmlLimit || 12000,
  );
  const textExcerpt = (document.body?.innerText || "")
    .replace(/\s+/g, " ")
    .slice(0, config.textLimit || 4000);

  return {
    url: pageUrl,
    title: document.title || pageUrl,
    findings,
    limitations,
    summary: {
      linkCount: allLinks.length,
      formCount: forms.length,
      iframeCount: iframes.length,
      scriptCount: scripts.length,
      inlineScriptCount: scripts.filter((script) => !script.src).length,
    },
    artifacts: {
      links: summarizedLinks,
      forms,
      htmlExcerpt,
      textExcerpt,
      resourceCounts: {
        links: allLinks.length,
        forms: forms.length,
        iframes: iframes.length,
        scripts: scripts.length,
      },
      dangerousInlinePatterns,
    },
  };

  function summarizeLink(link, currentUrl) {
    const rawHref = link.getAttribute("href") || "";
    let href = "";
    let sameOrigin = false;

    try {
      href = new URL(rawHref, currentUrl).toString();
      sameOrigin = new URL(href).origin === new URL(currentUrl).origin;
    } catch {
      href = "";
    }

    return {
      href,
      text: (link.innerText || link.textContent || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 120),
      sameOrigin,
      target: link.getAttribute("target") || "",
      rel: link.getAttribute("rel") || "",
    };
  }

  function summarizeForm(form, currentUrl) {
    const action = form.getAttribute("action") || currentUrl;
    let resolvedAction = currentUrl;
    let sameOrigin = true;
    let actionProtocol = new URL(currentUrl).protocol;

    try {
      const resolved = new URL(action, currentUrl);
      resolvedAction = resolved.toString();
      sameOrigin = resolved.origin === new URL(currentUrl).origin;
      actionProtocol = resolved.protocol;
    } catch {
      resolvedAction = action;
    }

    const inputs = Array.from(form.querySelectorAll("input, textarea, select")).map((input) => ({
      name: input.getAttribute("name") || "",
      type: input.getAttribute("type") || input.tagName.toLowerCase(),
    }));

    const hasSensitiveInput = inputs.some((input) =>
      /(password|token|secret|email|ssn|card|credit|auth)/i.test(
        `${input.name} ${input.type}`,
      ),
    );
    const hasCsrfToken = Array.from(form.querySelectorAll("input[type='hidden']")).some((input) =>
      /(csrf|xsrf|authenticity|requesttoken|formtoken)/i.test(
        `${input.getAttribute("name") || ""} ${input.getAttribute("id") || ""}`,
      ),
    );
    const method = (form.getAttribute("method") || "GET").toUpperCase();
    const likelySearchForm =
      /(search|q)/i.test(form.getAttribute("role") || "") ||
      /(search|q)/i.test(inputs.map((input) => input.name).join(" "));

    return {
      action: resolvedAction,
      actionProtocol,
      sameOrigin,
      method,
      hasSensitiveInput,
      hasCsrfToken,
      likelySearchForm,
      inputs: inputs.slice(0, 20),
    };
  }

  function dedupeBy(items, key) {
    const unique = new Map();
    for (const item of items) {
      const value = item[key];
      if (!value || unique.has(value)) {
        continue;
      }

      unique.set(value, item);
    }

    return Array.from(unique.values());
  }
}
