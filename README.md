<picture>
  <source media="(max-width: 640px)" srcset="docs/demo/cover.mobile.png">
  <img src="docs/demo/cover.png" width="100%" alt="Relais. Your coding agents in one browser tab.">
</picture>

<p align="center">
  <a href="#get-started">Get started</a> ·
  <a href="#answer-from-your-phone">Phone setup</a> ·
  <a href="#what-stays-local">Privacy</a> ·
  <a href="https://github.com/DimitriBouriez/Relais/releases">Releases</a> ·
  <a href="README.fr.md">Français</a>
</p>

**Install Relais today and pick up a coding session from last week.**

Relais reads the [histories your tools already save](docs/setup.md#local-data) on your Linux PC. Search across Codex, CC, Antigravity, OpenCode and DeepSeek Harness (DSH). One installed CLI is enough. Keep your existing logins, subscriptions and settings. There’s no Relais account or import step.

Can’t remember which tool you used for the search filters? [Search for `filters`](docs/demo/history-search.png), open the old thread and click **Resume**. If the terminal needs an answer while you’re away, you can reply from a paired phone.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/codex-keys.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/codex-still.png">
  <source media="(max-width: 640px)" srcset="docs/demo/codex-phone.gif">
  <img src="docs/demo/codex.gif" width="100%" alt="The Linux PC shows a pending Codex question. On the phone, choose where to save the filters and confirm with Enter. The tests finish on the PC.">
</picture>

*Simulated agent and fictional data. [Desktop and phone, 23s](docs/demo/codex.gif) · [Phone only, 11s](docs/demo/codex-phone.gif) · [Still image](docs/demo/codex-still.png)*

## Get started

Use a **Linux desktop** with Git, Node.js 22.13+ and npm. Sign in to at least one supported tool in a terminal first.

```sh
git clone https://github.com/DimitriBouriez/Relais.git relais
cd relais
npm ci
npm start
```

Your browser opens and pairs locally. Keep the server running. To reopen or unlock Relais, run `npm start` again from the same directory. The [setup guide](docs/setup.md#first-launch) covers native build tools, shell credentials and the option to stay signed in on a trusted PC.

## Working in a session

- **Find a thread.** Search [one history](docs/demo/inbox.png) by title, preview, project folder, tool, model or session ID. Pin the threads you keep coming back to
- **Follow the work.** A running session opens in the [live terminal](docs/demo/terminal.png). Choose **Read earlier messages** to browse the [saved conversation](docs/demo/chat.png), then **Back to live**. The terminal keeps running while you read
- **Copy and paste.** Select text and copy it without the common left margin. Open file links, [preview a pasted screenshot](docs/demo/dark.png) or freeze fast output while you select a passage
- **Get a second opinion.** [Hand off](docs/demo/handoff.png) prepares a draft for another tool. To [fork from an earlier message](docs/setup.md#fork-from-a-message), click **New chat** beside it. Review what will be shared before sending. Both sessions can edit the same files
- **Check usage.** See the [available quotas and costs](docs/demo/usage.png) or open [Conversation details](docs/setup.md#conversation-details) for the session ID and recorded token counts

**Closing a tab inside Relais stops its terminal.** Closing the browser leaves the work running. Stopping the Relais server stops all the terminals it hosts.

## Answer from your phone

Keep your Linux PC awake. [Pair your phone or laptop](docs/setup.md#private-access-with-tailscale) using Tailscale Serve and a passkey. Optional [notifications](docs/setup.md#notifications) can reach a paired phone with the page closed.

Open **Active terminals** and choose the session marked **Needs input**. On a touchscreen, arrows and special keys sit under the terminal. In the [Codex example](docs/demo/codex-keys.png), tap **Shift + ←** to see the question, **↓** to select the browser and **Enter** to confirm.

<details>
<summary><strong>Watch a DeepSeek Harness approval</strong> (14 seconds)</summary>

DSH shows its activity and permission requests directly in the conversation. Check the command before choosing **Deny** or **Allow once**. Here the phone authorizes one test run and asks for a landscape test.

<picture>
  <source media="(max-width: 640px) and (prefers-reduced-motion: reduce)" srcset="docs/demo/phone-approve.png">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/demo/flow-still.png">
  <source media="(max-width: 640px)" srcset="docs/demo/phone.gif">
  <img src="docs/demo/flow.gif" width="100%" alt="DSH asks to run npm run test:checkout. The phone approves once and asks for another test. Both screens show the result.">
</picture>

*Simulated agent and fictional data. [Desktop and phone](docs/demo/flow.gif) · [Phone only](docs/demo/phone.gif) · [Still image](docs/demo/phone-approve.png)*

</details>

## What stays local

Relais listens on `127.0.0.1` by default. It builds an index in memory. Pins, title changes, operational logs and temporary files stay on the PC. The project hosts no sync service and collects no telemetry.

Your tools still send prompts and attachments to their providers. Usage checks can contact providers. Optional [paid summaries](docs/setup.md#summarize-earlier-messages) send the text you review to DeepSeek after confirmation. Phone alerts use the browser’s push service without conversation titles or messages.

**Treat an unlocked browser like an open terminal.** A paired device can read histories and control ordinary sessions. [Extended permissions](docs/setup.md#device-permissions) are off by default. Keep the local port private. Relais has not had an independent security audit. Read the [security model](SECURITY.md) before pairing a device.

## What can I resume?

Relais can reconnect to terminals it started and resume saved sessions when the installed CLI supports it. Close any other terminal using the same session first. Relais cannot take over an arbitrary shell. Saved histories can omit live output. [DSH](docs/setup.md#deepseek-harness) uses its own ACP connection for live activity.

The host currently requires Linux. You can use a browser on macOS, Windows or a phone to control that host through private access. The interface is available in English and French.

[Setup and updates](docs/setup.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

Relais is an independent project. Tool names identify integrations. Their owners retain their respective trademarks.
