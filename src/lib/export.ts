import { reviewExportPayload, type UiReview } from "./reviewFormat";

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function downloadReviewJson(review: UiReview): string {
  const payload = reviewExportPayload(review);
  const json = JSON.stringify(payload, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const repoName = review.repoUrl.split("/").slice(-2).join("-") || "review";
  anchor.href = url;
  anchor.download = `auditflow-${repoName}-${review._id.slice(0, 8)}.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return json;
}

/**
 * Builds a self-contained, print-ready HTML report. The browser's print
 * dialog is used to save it as PDF, so no paid PDF dependency is required.
 */
export function buildPrintableReportHtml(review: UiReview): string {
  const payload = reviewExportPayload(review);
  const findings = payload.findings;
  const coverage = payload.coverage;
  const severityOrder = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
  const findingsHtml = severityOrder
    .map((severity) => {
      const group = findings.filter((finding) => finding.severity === severity);
      if (group.length === 0) return "";
      const rows = group
        .map(
          (finding) => `
          <article class="finding finding-${severity.toLowerCase()}">
            <header>
              <span class="badge">${escapeHtml(finding.severity)}</span>
              <span class="badge muted">${escapeHtml(finding.category)}</span>
              <code>${escapeHtml(finding.filePath)}:${finding.lineNumber}</code>
            </header>
            <p class="description">${escapeHtml(finding.description)}</p>
            ${
              finding.evidence
                ? `<pre class="evidence">${escapeHtml(finding.evidence.snippet)}</pre>`
                : ""
            }
            <p class="label">Suggested fix</p>
            <p class="fix">${escapeHtml(finding.suggestedFix)}</p>
            ${
              finding.sourceAgents.length > 0
                ? `<p class="meta">Reported by: ${escapeHtml(finding.sourceAgents.join(", "))}</p>`
                : ""
            }
          </article>`,
        )
        .join("");
      return `<section><h2>${severity} (${group.length})</h2>${rows}</section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Auditflow Report — ${escapeHtml(review.repoUrl)}</title>
<style>
  :root { color-scheme: light; }
  body { font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; color: #111827; margin: 32px; line-height: 1.5; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 24px 0 8px; text-transform: uppercase; letter-spacing: 0.06em; color: #374151; }
  .muted { color: #6b7280; }
  .meta { color: #6b7280; font-size: 12px; }
  .header { border-bottom: 1px solid #e5e7eb; padding-bottom: 16px; margin-bottom: 20px; }
  .verdict { font-weight: 700; }
  .incomplete { background: #fef3c7; border: 1px solid #f59e0b; padding: 10px 12px; border-radius: 8px; font-size: 13px; margin: 12px 0; }
  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 16px 0; }
  .stat { border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px; }
  .stat strong { display: block; font-size: 16px; }
  .stat span { font-size: 11px; color: #6b7280; text-transform: uppercase; letter-spacing: 0.05em; }
  .finding { border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px 14px; margin: 10px 0; page-break-inside: avoid; }
  .finding header { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 8px; }
  .badge { font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; border: 1px solid #d1d5db; }
  .badge.muted { color: #4b5563; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .description { margin: 6px 0; font-size: 14px; }
  .evidence { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 6px; padding: 8px; font-size: 11px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .label { font-size: 10px; text-transform: uppercase; letter-spacing: 0.08em; color: #6b7280; margin: 10px 0 2px; }
  .fix { margin: 0; font-size: 13px; white-space: pre-wrap; }
  ul { font-size: 13px; }
  @media print { body { margin: 18mm; } }
</style>
</head>
<body>
  <div class="header">
    <h1>Auditflow Review Report</h1>
    <p class="muted">${escapeHtml(review.repoUrl)}</p>
    <p class="muted">Review ID: ${escapeHtml(review._id)} · Created: ${escapeHtml(payload.createdAt)}</p>
    <p class="verdict">Verdict: ${escapeHtml(payload.verdict ?? "Pending")}</p>
    ${payload.summary ? `<p>${escapeHtml(payload.summary)}</p>` : ""}
  </div>
  ${
    coverage?.partial
      ? `<div class="incomplete"><strong>Partial review.</strong> ${coverage.processedFiles} of ${coverage.eligibleFiles} eligible files were processed (${(coverage.coverageRatio * 100).toFixed(1)}%). This report is not a complete approval.</div>`
      : ""
  }
  <div class="stats">
    <div class="stat"><strong>${payload.findings.length}</strong><span>Findings</span></div>
    <div class="stat"><strong>${coverage ? `${coverage.processedFiles}/${coverage.eligibleFiles}` : "—"}</strong><span>Files processed</span></div>
    <div class="stat"><strong>${payload.executionMetadata ? `${Math.round(payload.executionMetadata.latencyMs / 100) / 10}s` : "—"}</strong><span>Execution time</span></div>
    <div class="stat"><strong>${payload.executionMetadata ? payload.executionMetadata.tokensConsumed.toLocaleString("en-US") : "—"}</strong><span>Tokens</span></div>
  </div>
  ${
    coverage && coverage.limitations.length > 0
      ? `<ul>${coverage.limitations.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
      : ""
  }
  ${
    payload.executionMetadata?.estimatedCostUsd !== undefined
      ? `<p class="meta">Estimated API cost: $${payload.executionMetadata.estimatedCostUsd.toFixed(4)}. ${escapeHtml(payload.executionMetadata.pricingNote ?? "")}</p>`
      : ""
  }
  ${findingsHtml || "<p class='muted'>No actionable findings were produced.</p>"}
  <p class="meta" style="margin-top:28px">Generated by Auditflow. Findings are AI-assisted and must be verified by a developer.</p>
</body>
</html>`;
}

export function openReviewPdf(review: UiReview): void {
  const html = buildPrintableReportHtml(review);
  const win = window.open("", "_blank", "width=900,height=1000");
  if (!win) {
    throw new Error("Your browser blocked the report window. Allow pop-ups and try again.");
  }
  win.opener = null;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    try {
      win.print();
    } catch {
      // The user can still use their browser's print command.
    }
  }, 250);
}
