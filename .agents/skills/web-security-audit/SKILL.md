---
name: web-security-audit
description: Review a web project for defensive security issues and implement practical fixes. Use when auditing frontend or full-stack apps for XSS, CSRF, auth/session mistakes, insecure headers, secret exposure, unsafe storage, dependency risk, or when correlating code changes with runtime findings from a browser security audit extension.
---

# Web Security Audit

## Overview

Use this skill when a user wants a coding agent to inspect a web application for security weaknesses and either report or fix them. It is optimized for owned codebases, local/dev/staging environments, and browser-visible issues backed by source inspection rather than exploit-heavy testing.

## Scope And Guardrails

- Limit runtime testing to projects the user owns or explicitly controls.
- Prefer static review of application code, framework configuration, deployment config, and browser-visible behavior.
- If the user supplies output from the bundled extension, treat it as additional evidence, not ground truth.
- Do not provide exploit payloads, weaponization steps, credential attacks, or destructive testing workflows.
- When evidence is incomplete, say so plainly and recommend the next safe validation step.

## Workflow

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

## Output Format

Default to this structure unless the user requests another format:

- Findings first, ordered by severity.
- Each finding should include: title, severity, why it matters, affected files/routes, and the concrete fix.
- Then list open questions or validation gaps.
- If code changes were made, end with a short change summary and what was verified.

## Example Invocations

- "Use $web-security-audit to review this Next.js app for XSS, CSRF, and auth bypass risks."
- "Use $web-security-audit and this extension JSON report to patch the issues it found in my admin dashboard."
- "Use $web-security-audit to verify whether this Express app is leaking secrets or missing security headers."
