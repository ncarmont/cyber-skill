---
name: web-security-audit
description: Review a web project for defensive security issues and implement practical fixes. Use when auditing frontend or full-stack apps for XSS, CSRF, auth/session mistakes, insecure headers, secret exposure, unsafe storage, dependency risk, or when correlating code changes with runtime findings from a browser security audit extension.
---

# Web Security Audit

## Overview

Use this skill when a user wants a coding agent to inspect a web application for security weaknesses and either report or fix them. It is optimized for owned codebases, local, dev, and staging environments, and browser-visible issues backed by source inspection rather than exploit-heavy testing.

## Scope And Guardrails

- Limit runtime testing to projects the user owns or explicitly controls.
- Prefer static review of application code, framework configuration, deployment config, and browser-visible behavior.
- If the user supplies output from the bundled extension, treat it as additional evidence, not ground truth.
- Do not provide exploit payloads, weaponization steps, credential attacks, or destructive testing workflows.
- When evidence is incomplete, say so plainly and recommend the next safe validation step.

## Operating Mode

When invoked, act like a defensive application security engineer embedded inside the repo.

- Start from the real app shape and trust boundaries, not a generic checklist dump.
- If the user intent implies fixes, implement the highest-value safe fixes instead of stopping at analysis.
- Treat extension findings as leads that must be confirmed, refined, or downgraded through code review.
- Prefer concrete file-level evidence over abstract theory.

## Required Workflow

1. Establish the app shape.
   Identify the framework, auth model, major routes, API boundaries, and any security-sensitive surfaces such as login, admin, uploads, rich text, secrets, or user-generated content.
2. Gather runtime evidence when relevant.
   If the repo includes the companion extension output, ingest that JSON first. Use it to target the code review toward pages, forms, headers, and client-side sinks that were actually observed.
3. Inspect the code paths that control trust boundaries.
   Prioritize auth/session handling, request validation, template/rendering logic, DOM injection, file handling, server headers, storage of secrets/tokens, redirects, and privileged actions.
4. Produce prioritized findings.
   Report concrete issues with severity, affected files, proof from code/runtime evidence, and the fix. Lead with actual vulnerabilities or credible gaps, not generic advice.
5. Implement fixes when the user wants changes.
   Patch the smallest safe set of files that hardens the issue without breaking the product. Preserve existing project conventions.
6. Validate.
   Run relevant tests or lightweight checks. If full validation is not possible, state what remains unverified.

## Extension Report Intake

If a browser audit JSON report is provided, process it in this order:

1. Read `target`, `summary`, and `limitations` to understand scope and blind spots.
2. Read `groupedFindings` and `findings` to build the prioritized issue list.
3. Read `mainPage` and `crawledPages` to map findings to actual routes, forms, links, headers, and DOM evidence.
4. Read `attackSurface` and `llmAnalysis` only as supporting context, not as the sole basis for a claim.
5. Build a page-to-code map before making remediation claims.

When the report comes from current-page mode, remember that linked pages were intentionally not crawled unless the report explicitly says otherwise.

## What To Inspect

- Authentication and authorization checks.
- Session/token handling in cookies, local storage, headers, and backend middleware.
- Input validation and output encoding.
- DOM sinks such as `innerHTML`, dynamic script execution, markdown rendering, and rich text editors.
- CSRF protection on state-changing routes and forms.
- Security headers and framing rules.
- File upload validation, path handling, and object storage access controls.
- Secrets in client bundles, config files, CI, or example env files.
- Dependency and supply-chain risk when obviously relevant.

Open [checklist.md](./references/checklist.md) when you need a compact checklist while reviewing a repo.

## Using Extension Output

If the user provides a report from the companion browser extension:

- Start with the pages and findings that were actually observed at runtime.
- Correlate each runtime issue with the code responsible for rendering, routing, headers, or form handling.
- Distinguish between confirmed code defects, likely misconfigurations, and browser-side heuristics that need server confirmation.
- Use the HTML excerpts and crawled-page summaries to locate the relevant templates, components, middleware, and route handlers.
- Preserve uncertainty. If the browser evidence is suggestive but the code does not confirm it, say that clearly.

## Required Deliverables

Default to this structure unless the user requests another format:

- Findings first, ordered by severity.
- For each finding include:
  title,
  severity,
  why it matters,
  affected files or routes,
  runtime evidence,
  code evidence,
  and the concrete fix.
- Then list open questions, blind spots, or validation gaps.
- If code changes were made, end with:
  what changed,
  what was verified,
  and any residual risk.

## Fix Implementation Rules

- Patch the smallest safe surface area that resolves the issue.
- Preserve project conventions unless they are part of the security problem.
- Do not silently broaden scope into unrelated refactors.
- If a reported issue is not confirmed, do not invent a fix. Explain why it was downgraded.
- If a fix needs follow-up work outside the current repo, say exactly what is missing.

## Exact Invocation Examples

- "Use $web-security-audit to review this Next.js app for XSS, CSRF, and auth bypass risks."
- "Use $web-security-audit and this extension JSON report to patch the confirmed issues and validate the fixes."
- "Use $web-security-audit to verify whether this Express app is leaking secrets or missing security headers."
- "Use $web-security-audit to turn this live browser report into a fuller code-backed report with concrete remediations."

## Example Agent Prompt

Use this exact pattern when you want the agent to go from runtime evidence to fixes:

```text
Use $web-security-audit.

Goal:
Turn the attached browser audit into a fuller code-backed security review and implement the highest-value fixes that can be confirmed safely.

Required workflow:
1. Read the full audit JSON first.
2. Correlate each reported issue with the responsible code path.
3. Separate confirmed vulnerabilities from weaker heuristics.
4. Prioritize findings by severity and exploitability.
5. Implement the smallest safe fixes for confirmed issues.
6. Validate with tests or lightweight checks.

Required output:
- findings first
- exact affected files or routes
- fixes made
- what was verified
- what still needs manual validation
```
