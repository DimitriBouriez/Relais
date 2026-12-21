<p align="center">
  <img src="docs/demo/cover.png" alt="Relais. Close the tab. Keep the terminal. One local inbox for five coding agents." width="100%">
</p>

<p align="center">
  <a href="#get-started">Get started</a> ·
  <a href="docs/setup.md">Setup</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="README.fr.md">Français</a>
</p>

**One inbox for Codex, Claude Code, Antigravity, OpenCode and DeepSeek Harness (DSH).** Search across all five histories and pick up a conversation where you left off.

**Keep your setup.** Already signed in through your CLI? Relais uses that same tool on your computer. With a supported local login, you can start chatting without changing providers, editing agent settings or adding another API key.

**No Relais account. No hosted sync. No telemetry.** Your conversations are never sent to the Relais maintainers. Your agents still talk to their providers as usual. [See what stays local](#what-stays-local)

<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/inbox.png">
  <img src="docs/demo/flow.gif" width="100%" alt="Open a thread, switch to its terminal, preview a handoff, then close the tab while all three terminals keep running.">
</picture>

*14-second walkthrough with simulated agents, conversations and account data. [View stills](#screenshots)*

## How it fits into your day

- **Find that conversation.** Press `Ctrl+K` and type a project name. The tool icon travels with each thread
- **Read in chat.** Select text, copy code or paste a screenshot. Open the live terminal for shortcuts like `Shift+Left` in Codex. Answer DSH permission requests directly in chat
- **Close one or both.** Click the tab’s close button or middle-click it. Keep the terminal running or stop it with the tab. Relais can remember your choice
- **Switch tools mid-task.** Hand off recent messages as an editable draft. Review it before sending. The original conversation stays where it was
- **Check usage when you need it.** See supported quotas, monthly DSH token counts, OpenCode estimates and optional Baseten account costs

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

| Where | What happens there |
| --- | --- |
| Your computer | Relais reads the agents' existing histories. It keeps pins, title overrides, thread links, operational logs and temporary files locally. Browser preferences and pairing data stay in your browser |
| Your providers | Your CLI sends prompts and attachments under its own settings. Usage checks may contact providers. Review a handoff before sending any context to another tool |
| Relais maintainers | We run no backend for your sessions and receive no conversation history, credentials or usage reports from the app |

Relais listens on `127.0.0.1`. Shell-only credentials may require a supported local login. Optional Baseten account billing needs a separate private configuration. [Details](docs/setup.md)

**Pick up a thread on your phone.** By default only the local browser can connect. With [private access over Tailscale](docs/setup.md#private-access-with-tailscale), pair a phone or laptop from the Linux desktop and unlock it with a passkey. The computer must stay awake. Revoke a device without stopping your terminals.

**Treat an unlocked browser like an open terminal.** A paired device can read your histories and control standard sessions. Keep Relais off public networks. See the [security model](SECURITY.md).

## Screenshots

| [Shared history](docs/demo/inbox.png) | [Readable chat](docs/demo/chat.png) |
| --- | --- |
| [![Conversation history](docs/demo/inbox.png)](docs/demo/inbox.png) | [![Chat and code](docs/demo/chat.png)](docs/demo/chat.png) |
| [Live terminal](docs/demo/terminal.png) | [Editable handoff](docs/demo/handoff.png) |
| [![Interactive terminal](docs/demo/terminal.png)](docs/demo/terminal.png) | [![Handoff draft](docs/demo/handoff.png)](docs/demo/handoff.png) |
| [Usage](docs/demo/usage.png) | [Dark mode](docs/demo/dark.png) |
| [![Usage with fictional figures](docs/demo/usage.png)](docs/demo/usage.png) | [![Dark mode](docs/demo/dark.png)](docs/demo/dark.png) |

## Can I run it on macOS or Windows?

The current release runs on Linux desktops. The browser UI and [terminal library](https://github.com/microsoft/node-pty) are portable. The launcher, local access controls and checks for sessions already open elsewhere still need platform-specific work and testing on macOS and Windows.

## What can I resume?

Relais can resume supported saved threads and reconnect to terminals it started. It cannot take over an arbitrary existing shell. Native history formats and menus change, so the chat view can lag or omit terminal-only output. Open **Terminal** to see a CLI's interactive screen. [DeepSeek Harness](docs/setup.md#deepseek-harness) uses its ACP connection for live activity, approvals and model selection in chat.

[Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

Relais is an independent project. Tool names identify integrations. Their owners retain their respective trademarks.
