# Contributing to Relais

A small change with a reproducible example is welcome. Keep the default experience simple for someone with one CLI installed.

## Code and personal data

- Work in a clean checkout. Keep private settings, helper programs, real accounts, paths and local integrations outside it
- Make a new option generic and off by default when it adds access to external data. Expose only the fields needed by the browser
- Use temporary homes, generated IDs and synthetic messages for tests. Use reserved example domains for fictional accounts
- Capture demos in a fresh browser profile with simulated histories and providers. Inspect every image and recording, including account labels, terminal output, paths and metadata
- Never submit a real transcript, log, database, credential, service file, home directory, launch link or screenshots from a working session
- Keep the French and English interface strings and setup guides in sync

## Local checks

```sh
npm ci
npm test
npx playwright install chromium
npm run test:ui
```

`npm run test:all` runs the unit and browser suites together. Browser tests start isolated servers with simulated CLIs and temporary histories. The private access test needs the OpenSSL command line for a temporary certificate. It uses a simulated Tailscale network and Chromium’s virtual authenticator. Screenshots are written under the ignored `.artifacts` directory.

An optional `npm run test:installed` opens installed CLIs in temporary profiles without submitting prompts. Those executables may contact their providers. Use it only on a trusted Linux desktop.

## Before opening a pull request

Review `git diff --cached` and the files, messages and author addresses in every outgoing commit. Use a secret scanner such as Gitleaks and inspect media separately. Ignored files and automatic checks cannot catch everything. A later deletion does not remove data from earlier commits.

Describe what the user sees, how to reproduce it with synthetic data and which tests passed. Follow the [security policy](SECURITY.md) for anything sensitive.
