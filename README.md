<picture>
  <source media="(max-width: 640px)" srcset="docs/demo/cover.mobile.png">
  <img src="docs/demo/cover.png" width="100%" alt="Relais. Run coding agents on Linux. Reply from your phone.">
</picture>

<p align="center">
  <a href="#get-started">Get started</a> ·
  <a href="docs/setup.md#private-access-with-tailscale">Connect your phone</a> ·
  <a href="#what-stays-local">Privacy</a> ·
  <a href="README.fr.md">Français</a>
</p>

**Pick up a conversation from last week, even if you installed Relais today.**

Search the saved conversations of Codex, Claude Code, Antigravity, OpenCode and DeepSeek Harness (DSH) in one browser. Relais runs on your Linux PC and uses your existing logins and settings. One CLI is enough to get started. No Relais account or new API key required.

Forgot which tool you used for a shop’s search filters? [Search for `filters`](docs/demo/history-search.png), open the Codex thread and click **Resume**. Ask it to keep the filters for the next visit. You can close the browser while Codex works.

## Answer from your phone

Leave Relais running and your PC awake. [Private access](docs/setup.md#private-access-with-tailscale) is optional. It requires Tailscale Serve on HTTPS port 443 and a passkey. You can answer prompts without enabling automatic approvals.

The bell lists pending questions. [Enable notifications](docs/setup.md#notifications) on your phone to get an alert even after you close the page.

When a reply links to an image or video in your project, tap its name to [preview it in the conversation](docs/setup.md#images-and-videos). You can zoom in on a screenshot or skip to the last few seconds of a video from your phone or laptop.

**DSH** shows permission buttons in chat. With **Codex and the other three tools**, use the on-screen keys to answer in the live terminal.

### Codex asks where to save the filters

On your phone, open **Active terminals** and choose the session marked **Needs input**. In this example, tap **Shift + ←** to see the question, **↓** to select the browser and **Enter** to confirm. The reply appears on both screens.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/codex-keys.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/codex-still.png">
  <source media="(max-width: 640px)" srcset="docs/demo/codex-phone.gif">
  <img src="docs/demo/codex.gif" alt="The same Codex thread on Linux and a phone. On-screen keys confirm the choice to save the filters in this browser only.">
</picture>

*16 seconds with a simulated agent and fictional data. [Phone](docs/demo/codex-phone.gif) · [Both screens](docs/demo/codex.gif) · [Still image](docs/demo/codex-keys.png)*

<details>
<summary><strong>DeepSeek Harness asks to run the checkout tests</strong> (16-second demo)</summary>

Read the command `npm run test:checkout` and tap **Deny** or **Allow once**. These buttons are specific to DSH. Here the tests pass and you ask for a landscape test from your phone.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/phone-approve.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/flow-still.png">
  <source media="(max-width: 640px)" srcset="docs/demo/phone.gif">
  <img src="docs/demo/flow.gif" alt="The phone shows four active sessions. A tap approves the checkout tests on Linux. A follow-up sent from the phone and its reply also appear on the desktop.">
</picture>

*Simulated agent and fictional data. [Phone](docs/demo/phone.gif) · [Both screens](docs/demo/flow.gif) · [Still image](docs/demo/phone-approve.png)*

</details>

## Get a second opinion

For a second opinion, click **New chat** beside the answer you want to check. Keep the same model or switch tools. Relais shows how much history it will carry over, up to and including that answer. Review the text and add your question before sending. The original conversation stays open.

See [how forks work](docs/setup.md#fork-from-a-message) and [how long conversations are shortened](docs/setup.md#summarize-earlier-messages), including the optional paid summary.

## What stays local

Relais listens on `127.0.0.1` by default. Only a paired local browser can connect until you enable private access. Keep the local port off public networks.

| Where | What happens there |
| --- | --- |
| Your computer | Relais reads the agents' existing histories. It keeps pins, title overrides, thread links, operational logs and temporary files locally. Browser preferences and pairing data stay in your browser |
| Your providers | Your CLI sends prompts and attachments under its own settings. Usage checks may contact providers. Optional summaries of long conversations send the reviewed text to DeepSeek after you confirm |
| Optional phone notifications | Your browser’s push service delivers an encrypted alert without a thread title or message. It can see the destination and delivery timing |
| Relais maintainers | We host no sessions and receive no conversation history, credentials, usage reports or telemetry from the app |

**Treat an unlocked browser like an open terminal.** A paired phone can read histories and control ordinary sessions. You can revoke it from the PC without stopping those sessions.

Extended permissions are off by default. You can [allow a specific device](docs/setup.md#device-permissions) to control terminals already in this mode. Starting one or switching to this mode from that device requires a fresh passkey confirmation. Each tool’s own settings can already allow commands and file changes.

Relais has not had an independent security audit. Read the [security model](SECURITY.md) before pairing a device.

## Get started

Use a regular Linux desktop account with Git, Node.js 22.13+ and npm. Install and sign in to at least one supported CLI first. If your credentials exist only in shell variables or `node-pty` needs compiling, check the [setup guide](docs/setup.md#first-launch).

```sh
git clone https://github.com/DimitriBouriez/Relais.git relais
cd relais
npm ci
npm start
```

Your default browser opens and pairs locally. **Keep the server running.** Stopping it closes the terminals it hosts. Run `npm start` again from the same directory to reopen or unlock Relais. The interface follows your browser language, English or French.

## On the desktop

- **Live sessions.** Follow the work as it happens and preview pasted screenshots before sending. If the output scrolls too fast, choose **… > Freeze text** to hold it still while you copy
- **Read earlier messages.** Browse saved exchanges, copy a code block and click **Back to live** to return to the running session
- **[Hand off](docs/setup.md#hand-off).** Continue in another tool with recent messages or the whole conversation if it fits in the draft
- **Tabs.** Click the close button or middle-click a tab. Keep the terminal running or stop it too. Relais can remember your choice
- **Usage.** Check available quotas and token counts. The [usage guide](docs/setup.md#usage-and-costs) covers estimates, DeepSeek balances and Baseten costs

## Screenshots

[Phone approval](docs/demo/phone-approve.png) · [Summary preview](docs/demo/summary.png) · [Sample DeepSeek balance](docs/demo/deepseek.png)

| [Shared history](docs/demo/inbox.png) | [Saved messages](docs/demo/chat.png) |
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
