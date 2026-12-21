<picture>
  <source media="(max-width: 640px)" srcset="docs/demo/cover.mobile.png">
  <img src="docs/demo/cover.png" width="100%" alt="Relais. Control your coding agents from your PC or phone.">
</picture>

<p align="center">
  <a href="#get-started">Get started</a> ·
  <a href="docs/setup.md#private-access-with-tailscale">Connect your phone</a> ·
  <a href="SECURITY.md">Security</a> ·
  <a href="README.fr.md">Français</a>
</p>

**One inbox for Codex, Claude Code, Antigravity, OpenCode and DeepSeek Harness (DSH).** Search across all five histories and pick up a conversation where you left off.

**Step away from your desk without turning on automatic approvals.** When an agent needs permission, open the conversation on your phone and decide there. The terminal keeps running on your Linux PC.

Relais uses your tools’ existing logins and can reopen conversations you started before installing it. You don’t need a Relais account, hosted sync or a new API key to get started.

## Approve a command from your phone

In your phone browser, open **Active terminals** and look for **Needs input**. Here, DeepSeek Harness asks to run `npm run test:checkout`. The conversation, command and buttons fit in one column. Read the command and tap **Deny** or **Allow once**.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/phone-approve.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/flow-still.png">
  <source media="(max-width: 640px)" srcset="docs/demo/phone.gif">
  <img src="docs/demo/flow.gif" alt="The phone shows four active sessions. A tap approves the checkout tests on Linux. A follow-up sent from the phone and its reply also appear on the desktop.">
</picture>

*16-second demo with simulated agents and fictional data. [Phone view](docs/demo/phone.gif) · [Both screens](docs/demo/flow.gif) · [Still image](docs/demo/phone-approve.png)*

The tests pass. You ask about landscape mode from your phone and the reply appears in the same conversation on both screens.

With [private access](docs/setup.md#private-access-with-tailscale), you can also start a session, switch conversations or stop a terminal from your phone. You need Tailscale, a passkey on the paired device and an awake PC.

Relais leaves its automatic approval and extended permission modes off by default. When enabled, those modes are available only on the PC. Your tools’ own permission settings still apply.

## Fork a conversation at a message

Want a second opinion on the first fix? Tap **Fork** next to that reply, before the test results. Keep the same model or choose another one, even in a different tool. Review the draft, remove anything private and add your question. The later replies stay out of the draft. The original conversation stays open.

For [long conversations](docs/setup.md#summarize-earlier-messages), Relais can reuse a saved summary and the messages that follow it. If that still won’t fit, it prepares local excerpts. You can also review and send the earlier text to DeepSeek Flash for a paid summary. Sending the finished draft to the new agent is a separate step.

## On the desktop

- **Switch views.** Copy code or paste a screenshot in chat. Open the live terminal for shortcuts like `Shift+Left` in Codex
- **Close one or both.** Click the tab’s close button or middle-click it. Keep the terminal running or stop it with the tab. Relais can remember your choice
- **Check usage.** See supported quotas, local DSH token counts and OpenCode estimates. Optional integrations show your [DeepSeek balance and Baseten costs](docs/setup.md#usage-and-costs)

## Get started

Use a regular Linux desktop account with Git, Node.js 22.13+ and npm. Install and sign in to at least one supported CLI first. You can start with just one.

```sh
git clone https://github.com/DimitriBouriez/Relais.git relais
cd relais
npm ci
npm start
```

Your default browser opens and pairs locally. **Keep the server running.** Run `npm start` again from the same directory to reopen or unlock Relais. Closing the browser leaves terminals running on your computer. Stopping the server stops them.

The interface follows your browser language, French or English. See [setup and troubleshooting](docs/setup.md) for native build tools, history locations, permission settings and optional integrations.

## What stays local

| Where | What happens there |
| --- | --- |
| Your computer | Relais reads the agents' existing histories. It keeps pins, title overrides, thread links, operational logs and temporary files locally. Browser preferences and pairing data stay in your browser |
| Your providers | Your CLI sends prompts and attachments under its own settings. Usage checks may contact providers. Optional summaries of long conversations send the reviewed text to DeepSeek after you confirm |
| Relais maintainers | We host no sessions and receive no conversation history, credentials, usage reports or telemetry from the app |

Relais listens on `127.0.0.1`. Shell-only credentials may require a supported local login. DeepSeek balance and Baseten billing each use a separate optional private helper. [Details](docs/setup.md)

By default only the local browser can connect. Revoke a paired phone or laptop from the desktop without stopping any terminals.

**Treat an unlocked browser like an open terminal.** A paired device can read your histories and control standard sessions. Keep Relais off public networks. See the [security model](SECURITY.md).

## Screenshots

[Phone approval](docs/demo/phone-approve.png) · [Summary preview](docs/demo/summary.png) · [Sample DeepSeek balance](docs/demo/deepseek.png)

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
