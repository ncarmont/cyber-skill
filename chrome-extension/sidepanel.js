const results = document.querySelector("#results");
const statusText = document.querySelector("#status-text");
const auditStatusPill = document.querySelector("#audit-status-pill");
const progressLabel = document.querySelector("#progress-label");
const progressCount = document.querySelector("#progress-count");
const progressFill = document.querySelector("#progress-fill");
const progressSteps = document.querySelector("#progress-steps");
const progressDetail = document.querySelector("#progress-detail");
const downloadReportButton = document.querySelector("#download-report");
const refreshViewButton = document.querySelector("#refresh-view");

let currentAuditState = null;
let currentReport = null;

boot();

function boot() {
  downloadReportButton.addEventListener("click", downloadLastReport);
  refreshViewButton.addEventListener("click", restoreState);
  chrome.storage.onChanged.addListener(handleStorageChange);
  restoreState();
}

async function restoreState() {
  const storage = await chrome.storage.local.get(["auditState", "lastReport"]);
  currentAuditState = storage.auditState || null;
  currentReport = storage.lastReport || null;
  renderView();
}

function handleStorageChange(changes, areaName) {
  if (areaName !== "local") {
    return;
  }

  if (changes.auditState) {
    currentAuditState = changes.auditState.newValue || null;
  }

  if (changes.lastReport) {
    currentReport = changes.lastReport.newValue || null;
  }

  renderView();
}

function renderView() {
  renderAuditState(currentAuditState);
  renderReport(currentReport, currentAuditState);
  downloadReportButton.disabled = !currentReport;
}

function renderAuditState(auditState) {
  const status = auditState?.status || "idle";
  auditStatusPill.textContent = titleCase(status);
  auditStatusPill.className = `status-pill ${status}`;

  if (status === "running") {
    statusText.textContent = auditState.message || "Audit running.";
  } else if (status === "completed") {
    statusText.textContent =
      auditState.message ||
      `Audit finished at ${new Date(auditState.completedAt).toLocaleString()}.`;
  } else if (status === "error") {
    statusText.textContent = auditState.error || auditState.message || "The audit failed.";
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
    progressDetail.textContent = "Run an audit from the popup to stream live progress here.";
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

function renderReport(report, auditState) {
  if (!report) {
    results.innerHTML = renderEmptyState(auditState);
    return;
  }

  const summary = report.summary;
  const groupedFindings = report.groupedFindings || [];
  const limitations = (report.limitations || []).slice(0, 4);

  results.innerHTML = `
    <article class="summary-card">
      <h2>${escapeHtml(report.mainPage.title || report.target.url)}</h2>
      <p class="meta">${escapeHtml(report.target.url)}</p>
      <div class="summary-grid">
        <div class="stat">
          <strong>${summary.totalFindings}</strong>
          <span>Total findings</span>
        </div>
        <div class="stat">
          <strong>${summary.groupCount}</strong>
          <span>Grouped clusters</span>
        </div>
        <div class="stat">
          <strong>${summary.countsBySeverity.high + summary.countsBySeverity.critical}</strong>
          <span>High / critical</span>
        </div>
        <div class="stat">
          <strong>${summary.crawledPageCount}</strong>
          <span>Extra pages crawled</span>
        </div>
      </div>
      ${
        report.llmAnalysis?.parsed?.summary
          ? `<p><strong>LLM analysis:</strong> ${escapeHtml(report.llmAnalysis.parsed.summary)}</p>`
          : ""
      }
      ${
        report.llmAnalysis?.provider
          ? `<p class="meta"><strong>LLM route:</strong> ${escapeHtml(report.llmAnalysis.provider)} · ${escapeHtml(report.llmAnalysis.model)}</p>`
          : ""
      }
      ${
        report.attackSurface?.length
          ? `
        <div class="pill-list">
          ${report.attackSurface
            .slice(0, 8)
            .map((item) => `<span class="badge low">${escapeHtml(item)}</span>`)
            .join("")}
        </div>
      `
          : ""
      }
      ${
        limitations.length
          ? limitations.map((item) => `<p class="limitation">${escapeHtml(item)}</p>`).join("")
          : ""
      }
    </article>
    ${groupedFindings.map(renderGroup).join("")}
    ${report.crawledPages.slice(0, 3).map(renderCrawledPage).join("")}
  `;
}

function renderEmptyState(auditState) {
  if (auditState?.status === "running") {
    const progress = auditState.progress || {};
    return `
      <article class="loader-card">
        <div class="loader-head">
          <div class="spinner" aria-hidden="true"></div>
          <div>
            <h2>${escapeHtml(progress.currentStepLabel || "Audit in progress")}</h2>
            <p>${escapeHtml(auditState.message || "Collecting evidence.")}</p>
          </div>
        </div>
        <div class="progress-bar" aria-hidden="true">
          <span class="progress-fill" style="width: ${clampPercent(progress.percent)}%"></span>
        </div>
        <div class="step-list">
          ${(progress.steps || [])
            .map(
              (step) =>
                `<span class="step-chip ${escapeHtml(step.state || "upcoming")}">${escapeHtml(
                  step.label,
                )}</span>`,
            )
            .join("")}
        </div>
        <p class="progress-detail">
          ${escapeHtml(auditState.detail || progress.detail || "Collecting findings in real time.")}
        </p>
      </article>
    `;
  }

  if (auditState?.status === "error") {
    return `
      <article class="loader-card error-card">
        <div class="loader-head">
          <div>
            <h2>Audit failed</h2>
            <p>${escapeHtml(auditState.error || auditState.message || "Unknown error.")}</p>
          </div>
        </div>
      </article>
    `;
  }

  return `
    <section class="panel">
      <p class="empty">Run an audit from the popup. Grouped findings will appear here.</p>
    </section>
  `;
}

function renderGroup(group) {
  return `
    <article class="group-card">
      <div class="group-head">
        <div>
          <h2>${escapeHtml(group.label)}</h2>
          <p class="meta">${group.count} related finding${group.count === 1 ? "" : "s"}</p>
        </div>
        <span class="badge ${escapeHtml(group.severity)}">${escapeHtml(group.severity)}</span>
      </div>
      <div class="group-items">
        ${group.items.map(renderGroupedItem).join("")}
      </div>
    </article>
  `;
}

function renderGroupedItem(item) {
  return `
    <section class="issue-item">
      <div class="finding-head">
        <h3>${escapeHtml(item.title)}</h3>
        <span class="badge ${escapeHtml(item.severity)}">${item.occurrences}x</span>
      </div>
      <p>${escapeHtml(item.description)}</p>
      <p><strong>Recommendation:</strong> ${escapeHtml(item.recommendation)}</p>
      ${
        item.sources?.length
          ? `<p class="meta">${escapeHtml(item.sources.join(" · "))}</p>`
          : ""
      }
      ${
        item.evidence?.length
          ? `<p class="meta"><strong>Evidence:</strong> ${escapeHtml(item.evidence.join(" | "))}</p>`
          : ""
      }
    </section>
  `;
}

function renderCrawledPage(page) {
  const topFinding = page.findings?.[0];
  return `
    <article class="crawl-card">
      <div class="crawl-head">
        <h3>${escapeHtml(page.title || page.url)}</h3>
        <span class="badge low">${page.findings?.length || 0} findings</span>
      </div>
      <p class="meta">${escapeHtml(page.url)}</p>
      ${
        topFinding
          ? `<p><strong>Top issue:</strong> ${escapeHtml(topFinding.title)} (${escapeHtml(
              topFinding.severity,
            )})</p>`
          : `<p>No additional findings were captured on this crawled page.</p>`
      }
    </article>
  `;
}

async function downloadLastReport() {
  const { lastReport } = await chrome.storage.local.get(["lastReport"]);
  if (!lastReport) {
    statusText.textContent = "Run an audit before downloading a JSON report.";
    return;
  }

  const blob = new Blob([JSON.stringify(lastReport, null, 2)], {
    type: "application/json",
  });
  const objectUrl = URL.createObjectURL(blob);

  await chrome.downloads.download({
    url: objectUrl,
    filename: `web-security-audit-${Date.now()}.json`,
    saveAs: true,
  });

  setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
}

function clampPercent(value) {
  return Math.max(0, Math.min(100, Number(value) || 0));
}

function titleCase(value) {
  return String(value || "").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
