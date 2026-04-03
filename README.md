# cyber-skill

Chrome extension and Codex skill for live defensive web security audits.

## What is included

- `chrome-extension/`: MV3 extension that audits the current tab or a supplied URL.
- `.agents/skills/web-security-audit/`: Codex skill instructions for defensive review workflows.

## Public repo safety

- No API keys are hardcoded in this repository.
- OpenRouter keys are stored only in `chrome.storage.local` on the local Chrome profile at runtime.
- The extension does not write keys into downloaded audit reports.
- Host permissions are limited to `http` and `https` pages.
- Downloaded audit reports can contain page content captured during a scan. Review them before sharing.

## Before you publish or share

- Keep `.env`, private keys, extension packaging keys, and downloaded audit JSON files out of git.
- Use the included `.gitignore` as the baseline for local development.
- If you test against private sites, clear the saved OpenRouter key in the extension UI before handing over your browser profile.

## Load the extension

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Choose Load unpacked.
4. Select the `chrome-extension/` folder.
