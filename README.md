<p align="center">
  <img src="./chrome-extension/icons/icon-128.png" width="88" alt="cyber-skill icon" />
</p>

<h1 align="center">cyber-skill</h1>

<p align="center">
  <strong>Live browser evidence for faster, more defensible web security fixes.</strong>
</p>

<p align="center">
  A Chrome extension plus a Codex skill that audits the page in front of you, groups the
  findings, and hands a coding agent a fix-first remediation brief.
</p>

<p align="center">
  <img alt="Chrome MV3" src="https://img.shields.io/badge/Chrome-MV3-1f5c4d?style=for-the-badge" />
  <img alt="AI handoff ready" src="https://img.shields.io/badge/AI-Handoff%20Ready-a44c22?style=for-the-badge" />
  <img alt="Public repo safe" src="https://img.shields.io/badge/Public%20Repo-Safe%20By%20Default-426a3f?style=for-the-badge" />
</p>

## Why this exists

Most teams do not need a giant pentest platform every time they touch a page. They need a fast,
credible first pass that answers the practical questions:

- What would a browser actually see?
- Which findings are worth fixing first?
- Where in the codebase should an agent start?
- What should be patched now, and what still needs deeper validation?

`cyber-skill` is built for that gap.

It gives you a live in-browser audit, then turns that runtime evidence into something a coding
agent can actually use to produce a fuller report and implement targeted fixes.

## What you get

| Part | What it does | Why it matters |
| --- | --- | --- |
| `chrome-extension/` | Audits the current page or a supplied URL in Chrome | Captures what the browser really sees, not just static guesses |
| Live side panel | Streams progress, grouped findings, limitations, and JSON export | Lets you inspect the audit while the page stays in view |
| OpenRouter review | Adds an optional second-pass model review | Useful for summarizing risk and spotting patterns across the captured evidence |
| `web-security-audit` skill | Tells a coding agent exactly how to inspect code, confirm findings, patch safely, and validate | Turns a scan into actionable engineering work |
| AI handoff button | Copies a ready-to-paste remediation brief from the latest report | Shortens the jump from "findings" to "fixes" |

## The workflow

```text
Open the target page
        |
        v
Run a live audit in the extension popup
        |
        v
Watch progress in the side panel
        |
        v
Review grouped findings, limitations, and crawled-page coverage
        |
        v
Copy the AI fix brief from the popup
        |
        v
Paste it into a coding agent with the repo open
        |
        v
Correlate findings to code, implement fixes, and verify the result
```

## Quick start

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click `Load unpacked`.
4. Select the `chrome-extension/` folder.
5. Open the popup and run `Audit Current Page` or `Open And Audit URL`.
6. Review the live report in the side panel.
7. Click `Copy AI Fix Brief` in the popup when you want a coding agent to take over.

## Use it with a coding agent

The extension is designed to work with the bundled `web-security-audit` skill.

The intended flow is:

1. Run the browser audit first.
2. Copy the AI handoff brief from the popup.
3. Paste that brief into your coding agent while the target repo is open.
4. Let the agent use `$web-security-audit` to:
   correlate runtime findings with the responsible code paths,
   confirm which issues are real,
   implement the highest-value fixes,
   and validate what changed.

The popup-generated brief includes:

- the exact skill invocation
- a fix-first workflow
- required deliverables
- the latest audit JSON report

That means the agent gets both the instructions and the evidence in one paste.

## What the skill is good at

- XSS and unsafe DOM sink review
- CSRF and form handling review
- missing or weak browser security headers
- unsafe navigation or embedding patterns
- secret exposure checks in app code or config
- runtime-to-code correlation after a live browser audit
- implementing small, defensible fixes instead of stopping at theory

## What this is not

- not a replacement for a full manual pentest
- not a destructive scanner
- not a credential attack tool
- not a guarantee that every issue is exploitable or confirmed without code review

The extension deliberately stays shallow. It does not submit forms, brute-force inputs, or run
weaponized payloads.

## Security and privacy

- No API keys are hardcoded in this repository.
- OpenRouter keys are stored locally in `chrome.storage.local` on the current Chrome profile.
- Audit reports do not include the saved API key.
- Host permissions are limited to `http://*/*` and `https://*/*`.
- Downloaded audit JSON can contain captured page content, excerpts, links, forms, and findings.
- If you audit private systems, review the exported report before sharing it.

## Public GitHub checklist

This repo is set up to be publish-safe by default.

- `.gitignore` excludes env files, private keys, extension package artifacts, and downloaded audit reports.
- The repo should stay free of local browser exports, temporary fixtures, and packaging secrets.
- If you test with a real OpenRouter key, keep it in the extension UI only and clear it before sharing your browser profile.

## Repo layout

```text
.
+-- .agents/skills/web-security-audit/
|   +-- SKILL.md
|   +-- agents/openai.yaml
|   `-- references/checklist.md
`-- chrome-extension/
    +-- background.js
    +-- manifest.json
    +-- openrouter-config.js
    +-- popup.html
    +-- popup.js
    +-- popup.css
    +-- sidepanel.html
    +-- sidepanel.js
    `-- icons/
```

## When it shines

`cyber-skill` is a strong fit when you need a practical, engineering-friendly review for:

- a landing page about to ship
- a dashboard with forms and account actions
- a marketing site with embedded scripts and outbound links
- a product surface where you want quick security hardening without slowing the team to a crawl

## Included skill

The bundled skill lives at
[`.agents/skills/web-security-audit/SKILL.md`](./.agents/skills/web-security-audit/SKILL.md).

It tells the agent exactly how to:

- ingest extension output
- inspect the app's trust boundaries
- prioritize real findings over generic advice
- patch the smallest safe surface area
- validate what remains unverified

If you want the fastest path from "scan" to "fix," this repo is built for that loop.
