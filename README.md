<p align="center">
  <img src="docs/demo/cover.png" alt="Relais. Close the tab. Keep the terminal. One local inbox for four coding agents." width="100%">
</p>

<p align="center">
  <a href="#get-started">Get started</a> ·
  <a href="docs/setup.md">Setup</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="README.fr.md">Français</a>
</p>

**Relais brings Codex, Claude Code, Antigravity and OpenCode into one browser window on Linux.** Search across their histories, pick up a conversation and switch between readable chat and the live terminal.

Start with the command-line tools you already use. Relais runs on your machine, with no Relais account, hosted relay or browser extension.

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/inbox.png">
  <img src="docs/demo/flow.gif" width="100%" alt="Open a thread, switch to its terminal, preview a handoff, then close the tab while all three terminals keep running.">
</picture>

*14-second walkthrough with simulated agents, conversations and account data. [View stills](#screenshots)*

## How it fits into your day

- **Find that conversation.** Press `Ctrl+K` and type a project name. The tool icon travels with each thread
- **Read in chat.** Select text, copy code or paste a screenshot. When a tool asks a question, use its real terminal, including `Shift+Left` in Codex
- **Leave work running.** Middle-click a tab to close it. Reopen its terminal from the sidebar or stop it there with a separate confirmation
- **Switch tools mid-task.** Hand off recent messages as an editable draft. Review it before sending. The original conversation stays where it was
- **Check usage when you need it.** See supported quotas, local OpenCode estimates and optional Baseten account costs in one place

## Get started

Use a regular Linux desktop account with Git, Node.js 22.13+ and npm. Install and sign in to at least one supported CLI first. You can start with just one.

```sh
git clone https://github.com/DimitriBouriez/relais.git
cd relais
npm ci
npm start
```

Your default browser opens and pairs locally. **Keep the server running.** Run `npm start` again from the same directory to reopen or unlock Relais. Closing the browser leaves hosted terminals running. Stopping the server stops them.

The interface follows your browser language, French or English. See [setup and troubleshooting](docs/setup.md) for native build tools, history locations, permission settings and optional integrations.

## What stays local

Relais listens on `127.0.0.1`. It reads supported native histories and saves its own pins, title overrides and thread links separately. It has no hosted sync service. The CLIs still use their own accounts, network connections and permissions. Usage checks can contact providers.

**Treat an unlocked browser like an open terminal.** Use trusted projects and keep Relais off public networks. See the [security model](SECURITY.md).

## Screenshots

| [Shared history](docs/demo/inbox.png) | [Readable chat](docs/demo/chat.png) |
| --- | --- |
| [![Conversation history](docs/demo/inbox.png)](docs/demo/inbox.png) | [![Chat and code](docs/demo/chat.png)](docs/demo/chat.png) |
| [Live terminal](docs/demo/terminal.png) | [Editable handoff](docs/demo/handoff.png) |
| [![Interactive terminal](docs/demo/terminal.png)](docs/demo/terminal.png) | [![Handoff draft](docs/demo/handoff.png)](docs/demo/handoff.png) |
| [Usage](docs/demo/usage.png) | [Dark mode](docs/demo/dark.png) |
| [![Usage with fictional figures](docs/demo/usage.png)](docs/demo/usage.png) | [![Dark mode](docs/demo/dark.png)](docs/demo/dark.png) |

## Scope

Relais is an early Linux desktop project. It can resume supported saved threads and reconnect to terminals it started. It cannot take over an arbitrary existing shell. Native history formats and menus change, so the chat view can lag or omit terminal-only output. Switch to **Terminal** whenever you need the exact interactive screen.

[Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

Relais is an independent project. Tool names identify integrations. Their owners retain their respective trademarks.
