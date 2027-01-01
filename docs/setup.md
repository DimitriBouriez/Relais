# Running Relais on Linux

[Overview](../README.md) · [Français](setup.fr.md) · [Security](../SECURITY.md)

## First launch

Use a regular Linux desktop account. You need Git, Node.js 22.13 or later with built-in SQLite, npm, a recent desktop browser and either `gio` or `xdg-open`. Building the native terminal module from source may require Python 3, make, a C++ compiler and matching Node headers.

Run your chosen tool once in a trusted folder. Make sure its login works in the terminal. Relais looks on your `PATH` for `codex`, `claude`, `agy`, `opencode` and `dsh`. You can install any subset. Tools that depend only on an API key exported in your shell may need their own supported credential store. Relais passes a limited set of environment variables to child processes.

```sh
git clone https://github.com/DimitriBouriez/Relais.git relais
cd relais
npm ci
npm start
```

Keep the first process running. Starting again with the same settings opens the running instance. If the browser is locked, run `npm start` again. Leave the conversation tab open to return to the same thread.

Local sessions expire after 12 hours by default. On a personal computer, start the service with `RELAIS_KEEP_LOCAL_SESSION=1 npm start` to stay signed in. Anyone using that browser profile can then control your terminals. Clicking the lock or restarting the service ends the session.

- `npm start -- --server-only` runs in the foreground without opening a browser
- `npm start -- --open` opens an existing server through the local launcher
- `Ctrl+C` in the server terminal shuts down Relais and its hosted terminals

## Private access with Tailscale

This is optional. Leave the local port on loopback. Keep the Linux computer awake with Relais running. Use the same personal Tailscale account on both devices, without device tags. You need MagicDNS, [HTTPS certificates](https://tailscale.com/docs/how-to/set-up-https-certificates), a Tailscale CLI with Unix socket support and a recent browser with passkeys and screen lock. Certificate records can reveal your computer's DNS name.

1. Check `tailscale serve status`. Reserve the whole HTTPS port 443 for Relais. If it already hosts something, stop here and preserve that configuration. Restrict access to your devices in the [tailnet policy](https://tailscale.com/docs/features/access-control/grants)
2. Finish any active work before stopping an existing instance. Start Relais with `RELAIS_TAILSCALE=1 npm start`. This adds a private socket. It leaves network settings unchanged
3. In a second terminal under the same desktop account, use the same runtime directory as Relais. Run the following commands. Use [Serve](https://tailscale.com/docs/reference/tailscale-cli/serve) only. Never enable Funnel or forward the local port

```sh
runtime="${RELAIS_RUNTIME_DIR:-${XDG_RUNTIME_DIR:-$HOME/.cache}/relais-web}"
test -S "$runtime/private.sock" && tailscale serve --bg --https=443 "unix:$runtime/private.sock"
tailscale serve status
```

4. Open **Remote access** in the local sidebar. Choose the online device and click **Pair**. Scan the QR code on that device or open the private address and enter the eight digits shown on the desktop. Keep the dialog open. The invitation expires after three minutes
5. Create a passkey, then choose **Unlock** and verify your identity. Bookmark the private address without the pairing code. Each new session needs a passkey and lasts up to one hour. Reopen the private address after a restart

Only pair devices you trust with all your histories, linked project media and ordinary terminals. A standard tool can still act with your account's permissions. See [security](../SECURITY.md#optional-private-access).

Use **Remote access** on the desktop to revoke a device, including a device that is offline. To disable remote access, revoke devices, check that the Serve route still belongs to Relais, run `tailscale serve --https=443 off` and restart Relais without the option after saving your work. The background Serve route persists across reboots until removed.

### Using your phone

Open the private address in your phone browser. You can add the root address to your home screen. Leave out the invitation code and any conversation link. The shortcut opens Relais and you still need your passkey when the session expires.

Open the sidebar and tap **Active terminals**. Choose a session marked **Needs input**. For terminal sessions, Relais estimates this status from the screen. Check the live screen if you are unsure.

- **Codex.** If the terminal shows a pending question with `Shift + ←`, tap that key on your phone. Use the arrows to select an answer, check the selection and tap **Enter**. [Watch the Codex example](demo/codex-phone.gif)
- **DeepSeek Harness.** Read the command in chat. Choose **Deny** or **Allow once** when offered. If Relais cannot show the full request, only **Deny** is available. [Watch the DSH example](demo/phone.gif)
- **Other tools.** Follow the prompt in the interactive terminal. The keys are at the bottom of the screen

To copy a passage, tap the text cursor icon next to the font size. Press and hold a word, then adjust the handles. Tap **Copy**, then the back arrow to return to the live terminal. In the DSH activity view, press and hold the text directly.

The computer runs the work and both browsers display the saved messages. Unsent drafts stay in the browser where you typed them. Revoking a device from the PC ends its access without stopping the terminals.

### Device permissions

New devices start with standard permissions. If you have enabled `RELAIS_ALLOW_EXTENDED=1` on the PC, open **Remote access** there. Select **Standard permissions** beside the device and confirm **Allow extended permissions**. Changing this setting signs the device out and clears unsent drafts. Save them first.

Once unlocked, that device can send input to running terminals with extended permissions without another check per message. These terminals may act outside the project without asking. Starting or resuming one in this mode, or switching to it, requires a new passkey confirmation. To withdraw this permission, click **Extended permissions** beside the device on the PC and return to standard permissions. Terminals keep running.

### Images and videos

Select **Copy path** next to a file name to copy its full path on the PC to your clipboard without opening the image or video.

Tap a media link in a saved message. Tap the image to zoom, use the video controls to seek or use the arrows to move between files in the same message. The browser requests the file from your PC when you open it. Playback depends on your browser’s codecs.

Relais recognizes absolute paths, `~/` paths and local `file:///` links to PNG, JPEG, GIF, WebP, AVIF, MP4, M4V, MOV and WebM files. By default the file must be inside the conversation’s working folder under your home directory. The home directory itself is excluded. If you set `RELAIS_PROJECTS_DIR`, only files under that root are eligible, including links in conversations started from home. Hidden paths and symlinks are excluded.

### Notifications

Open **Settings** at the bottom of the sidebar. On the PC, turn on **Play a sound for questions** to hear a chime when a terminal needs your input. Completed tasks stay silent. Leave a Relais tab open and click in the page after loading it to allow sound.

**Settings > Notifications** lists pending questions. Choose **Enable** for browser alerts. On the PC, keep a Relais tab open.

On a paired phone, enable notifications in the same menu and allow them in your browser. Open **Notifications** again and tap **Test**. Alerts can arrive with the page closed if Relais is running on the PC. Delivery depends on your browser and phone settings. If the subscription expires, select **Enable** again.

Tap an alert to return to a pending question. You still need Tailscale and the usual sign-in. For a PC-only terminal, "Reply needed on your PC" gives no access to the terminal. Locking Relais keeps alerts on. Choose **Disable** under **Notifications** or revoke the device from the PC to stop them.

## Working with threads

Use `Alt+N` for a new conversation and `Ctrl+K` to switch. Choose a working folder inside your home directory. Models and reasoning options vary by tool, version and provider. The default comes from the thread or the tool. A live session may open a native selector.

If CC asks you to trust your home folder on every launch, choose a project folder when starting a new conversation. Relais remembers that folder for new CC conversations that would otherwise start in your home folder. Resuming a thread keeps its original folder. You still decide which folders to trust.

Drag a conversation tab left or right, or focus it and press `Alt+Shift+←` or `Alt+Shift+→`. **History** stays first. This browser remembers the order. The sidebar and **Active terminals** follow it, with terminals that have no tab listed last.

Click the **×** on a Relais tab or middle-click it to close the tab and stop its terminal. A saved conversation with an idle terminal closes in one click. Saved messages stay in your history. Closing a browser tab or quitting the browser leaves terminals running.

Relais asks for confirmation if the conversation hasn’t been saved or if it detects ongoing work, a pending question, an unsent draft or a live view on another screen. Press Escape to cancel. Detection is approximate. Save your drafts before reloading or locking the page.

You can resume a saved conversation if the CLI supports it. Close any other terminal using the same conversation first.

### Terminal and copying

An active session opens live. Click the **Read earlier messages** icon to browse saved exchanges. **Back to live** returns to the running session. A closed conversation opens straight to its saved messages.

Paste a screenshot during a live session. Click the thumbnail to enlarge it or the cross to remove it before sending. If the tool supports images, you can attach up to four PNG, JPEG or WebP files, up to 16 MiB combined. After you send an image in a live terminal, its preview stays in this tab until you dismiss it, add another image, leave the conversation or reload.

On desktop, conversation controls sit to the right of the tabs. Controls that don’t fit move into the **…** menu. Use your keyboard to control the terminal. On touchscreens, special keys stay at the bottom.

The terminal shows the text the tool sends. When Relais matches a line to a saved reply, it uses the chat font and restores bold text. Code, links and uncertain matches keep their fixed spacing.

- Scroll to the top of the terminal with the wheel or swipe down. Pause and scroll up again. If Relais recognizes a message on screen, it opens the saved conversation at that message
- If the tool handles scrolling itself or there is no unique match, use **Read earlier messages**. If another screen has control, click **Back to live** to take over here
- Drag to select text, right-click the selection and choose **Copy**. You can also use the **Copy** button or press `Ctrl+C` (`Cmd+C` on Mac). With no selection, `Ctrl+C` still interrupts the terminal
- The highlight follows the text. Copies omit the shared left margin, trailing spaces and blank lines at either end. Table columns, paragraph breaks and relative indentation stay intact
- Click or tap an underlined link to open a web page, PDF, image or video in a new tab. ZIP archives download directly
- HTML previews block scripts by default. To open an interactive presentation on the host computer, set `RELAIS_OPEN_LOCAL_HTML=1` and click its terminal link. Only open files you trust. Remote devices keep the static preview
- Right-click a link to copy the web address or full path on the PC. A text selection takes priority. Relative paths start in the working folder used to launch the terminal. The [same folder limits](#images-and-videos) apply to local files
- If the output is scrolling, choose **… > Freeze text** or tap **Select text** on a phone. The program keeps running. Select a passage to reveal **Copy**. **Back to live** or `Esc` clears the temporary view from the browser
- Use **-** and **+** to adjust the text size. Click the number to reset it. This preference stays in this browser
- DSH expands its activity view as soon as it has output. You can still type and respond to permission requests

### Conversation details

Open **… > Conversation details**. Copy the tool’s own conversation ID or refresh the counters. Relais reads the local records for this thread on demand. The columns compare cumulative usage with the latest recorded call. One message can trigger several calls.

Input includes cache reads and writes. The hit rate is the share of input read from cache. Output includes reasoning. The context window is the model’s capacity, independent of cumulative usage. Available counters vary by tool. OpenCode costs are local estimates.

### Hand off

Choose **Hand off** and pick the next tool. Relais offers up to ten recent messages within 28,000 characters. For more context, open the menu under the last saved exchange. It shows whether the whole conversation fits in the draft or if Relais can include a saved summary or excerpts.

Click **Review and edit text** to remove sensitive details. Check **Name and folder** and click **Prepare draft**. Attachments, progress updates and permissions stay with the original session. The [optional summary](#summarize-earlier-messages) requires separate confirmation.

### Fork from a message

Click **New chat** beside a saved message. The quote at the top shows the last message included in the copy. Later messages stay in the original conversation. Choose the destination tool and model. The original terminal and its draft stay open.

- For a completed Codex answer, **Copy this conversation with Codex** uses [Codex’s native fork](https://developers.openai.com/codex/app-server/#fork-a-thread) through that turn. This also preserves native context that Relais cannot read as text. Use Codex CLI 0.179.0 or later. Clear the checkbox to use a text draft
- For a text copy, Relais counts the messages it includes, even those on earlier pages. It leaves out attachments. For a long conversation it prefers the latest saved summary before the selected message and the messages since then. If the text is still too long, it counts full messages, excerpts and omitted messages separately. Use **Review and edit text** to check exactly what you will share before switching providers

Click **Prepare draft**. The text history appears above your question. Click the pencil to edit it or the cross to remove it. Relais includes it once, when you send your first request. The destination model can have a smaller context limit.

Both conversations work on the same files. For a text copy, you can choose a different folder under **Name and folder**. No Git branch is created.

### Summarize earlier messages

When the context exceeds about 106,000 characters, Relais prefers the latest saved summary and subsequent messages if they fit in the draft. If the draft still needs excerpts, **Summarize earlier messages** offers another option. Enable it with `RELAIS_DEEPSEEK_SUMMARIES=1` and the private `RELAIS_DEEPSEEK_HELPER` described below.

1. Relais reads the original conversation up to the selected message. It keeps about 80,000 characters of recent text in the draft, favoring whole messages. If the selected message alone exceeds that size, its beginning appears in the summary preview
2. Check the editable preview. It masks some common credential formats. Remove any remaining sensitive details. **Back** keeps the local excerpts without using credits
3. **Send to DeepSeek** uses your credits. It sends the reviewed text in parts of up to 120,000 characters to [DeepSeek Flash](https://api-docs.deepseek.com/quick_start/pricing/) with [Low reasoning effort](https://api-docs.deepseek.com/guides/thinking_mode/). Each subsequent part includes the previous summary. You can stop at any point. Charges may apply for requests already sent
4. Review the final summary and the recent messages in the editable draft before sending it to the destination model. You can choose a different model for this step

In this [fictional example](demo/summary.png), the conversation has 454 messages. Confirming the summary sends the reviewed text of the first 181 messages to DeepSeek. The last 273 stay in the draft in full. Only when you send the draft does the destination agent receive the summary and the 273 recent messages, including your edits.

The split depends on text length. These limits allow space for speaker labels. The review supports up to about 8 million characters. Summarizing does not start a terminal. Relais keeps the text and summaries out of its logs.

## Switching permissions in a conversation

Click **Read earlier messages** and then the shield below the message box. Hover for a short explanation or open the selector to compare modes on a phone. Selecting a mode changes nothing until you confirm. Wait for the tool to finish and answer any pending questions first.

- **DSH** applies the new mode to the next message without restarting when its profile supports switching. The conversation keeps this setting
- **The other four tools** restart just this terminal and resume the same saved conversation after confirmation. Relais keeps the folder, profile, launch options and Relais draft. Unsent input in the terminal will be lost
- For those four tools the button shows the mode requested at launch. Tool version, account, project rules and changes made directly in the terminal can affect actual permissions. Check the terminal before continuing

**Profile settings** uses the tool's own defaults, which may already allow some actions. Automatic review in Codex can approve requests on your behalf. In OpenCode, **Auto-approve** allows requests unless explicitly denied. Extended permissions can disable approval prompts and isolation.

## DeepSeek Harness

Install [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) separately and sign in using DSH's own credential store. Relais recognizes the npm executable from `@deepseek-ai/dsh`. Other programs also use the name `dsh`. For a trusted custom launcher, set `RELAIS_DSH_BIN` to its absolute path. Use a Node.js release supported by DSH. Reading compressed v4 logs in Relais requires [built-in Zstandard support](https://nodejs.org/api/zlib.html#zlibzstddecompresssyncbuffer-options) (Node.js 22.15+ on the 22.x line).

Choose **DSH** in **New conversation** or open a saved thread in its original folder. Relais starts one local [ACP process](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/acp/acp/README.md) per active thread. DSH may initialize its ACP profile the first time. No separate DSH web server is required.

- Select the model and reasoning effort when starting a thread. Levels depend on the model. If the profile catalog is unavailable, choose them after opening the thread. Resuming keeps the settings saved by DSH
- **DSH activity** shows the current session's output and tool names. **Interrupt** cancels a turn and leaves the conversation open
- **Startup permissions** defaults to **Write in the working folder**. Choose **Read only** for a review. When DSH asks for permission, check the action and choose **Deny** or **Allow once**
- If you have enabled `RELAIS_ALLOW_EXTENDED=1`, **Extended permissions** lets DSH act outside the working folder with your account's privileges. DSH uses its [danger-full-access preset](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/interaction/permission-presets/README.md) and denies actions that still require approval
- To change permissions, open **Conversation permissions** below the message box. Relais asks you to confirm extended permissions again on resume
- Paste images when the session advertises support. The selected model must also accept them
- **Usage** totals the tokens reported in local top-level session logs for the current UTC month. The figure excludes missing logs and may differ from your bill

Relais asks DSH to disable the [additional session log upload](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session/session-log-deepseek/README.md) for this process. DSH still sends prompts, context and attachments to your provider. Opening the same conversation later with log uploads enabled can transmit earlier events. Check your DSH settings before resuming outside Relais.

## Local data

| Data | Default location |
| --- | --- |
| Codex | `$CODEX_HOME` or `$HOME/.codex`, including session files |
| Claude Code | `$CLAUDE_CONFIG_DIR` or `$HOME/.claude`, including project transcripts |
| Antigravity | `$HOME/.gemini/antigravity-cli`, including summaries and supported transcripts |
| OpenCode | `opencode/opencode.db` under `$XDG_DATA_HOME` or `$HOME/.local/share` |
| DeepSeek Harness | v4 session logs under `$DSH_HOME/sessions` or `$HOME/.dsh/sessions` |
| Pins, renamed titles, thread links and last CC project folder | `choix.json` under `$XDG_STATE_HOME/relais-web` or `$HOME/.local/state/relais-web` |
| Operational logs | Daily files under `logs` in the state directory |
| Launcher socket, temporary links and attachments | `$XDG_RUNTIME_DIR/relais-web` or `$HOME/.cache/relais-web` |
| UI preferences, tab IDs and browser pairing | Local browser storage and session cookie |

The server builds an in-memory index and reads messages in pages. It does not import history into Git. Native tools still create and update their own files. Relais expects supported local storage formats, including OpenCode's v2 tables. History support depends on the installed version.

## Optional settings

Set these in your own shell or a private user service, outside the checkout. Use absolute paths. Restart with the same settings only after checking for active terminals. Relais does not read a project `.env`.

| Variable | Effect |
| --- | --- |
| `RELAIS_PORT` | Local port, default `47891`. The host stays on loopback |
| `RELAIS_KEEP_LOCAL_SESSION` | Set to `1` to renew a paired local browser session. It expires after a year without use. Remote sessions still expire after one hour |
| `RELAIS_TAILSCALE` | Set to `1` for the private Serve socket. Device registrations are stored in `devices.json` in the private state directory |
| `RELAIS_STATE_DIR` | Private preferences and logs directory, owned by your account with mode `0700` |
| `RELAIS_RUNTIME_DIR` | Private socket and temporary directory, also `0700` |
| `RELAIS_PROJECTS_DIR` | Suggest folders up to two levels below a project root and limit media previews and terminal file links to that tree |
| `RELAIS_OPEN_LOCAL_HTML` | Set to `1` to open linked HTML files in the host computer’s default browser. Scripts in the file can run and access the network. Off by default |
| `RELAIS_DESKTOP_DIR` | Read recognized thread shortcuts from a desktop directory. The indexer never executes shortcut commands |
| `RELAIS_AGY_LABEL` | Display name for the main Antigravity profile |
| `RELAIS_AGY_SECOND_HOME` and `RELAIS_AGY_SECOND_BIN` | A separate home directory and a trusted executable that runs the second Antigravity profile. Configure both together |
| `RELAIS_AGY_SECOND_LABEL` | Display name for the second profile |
| `RELAIS_AGY_SECOND_IMAGES` | Optional existing attachment directory visible to the second profile |
| `DSH_HOME` | DSH data directory shared by the history reader and the local DSH process |
| `RELAIS_DSH_BIN` | Optional trusted DeepSeek Harness launcher with ACP support |
| `RELAIS_USAGE_DIR` | A folder already trusted by Claude Code for reading usage. Defaults to `$HOME/Documents` |
| `RELAIS_BILLING_HELPER` | Private executable for optional Baseten billing |
| `RELAIS_DEEPSEEK_HELPER` | Private executable for the optional DeepSeek account balance |
| `RELAIS_DEEPSEEK_SUMMARIES` | Set to `1` to offer paid summaries of long conversations using the same key. Off by default |
| `RELAIS_ALLOW_EXTENDED` | Setting `1` adds extended permissions at launch and enables automatic approvals and extended permissions in the conversation. Leave unset to keep the default Relais safeguards |
| `RELAIS_PREFER_XHIGH` | Set to `1` to suggest `xhigh` for new conversations. If unavailable, Relais tries `high`, `medium` and `low` in order. Resumed sessions keep their own settings |
| `RELAIS_PREFER_EXTENDED` | Set to `1` with `RELAIS_ALLOW_EXTENDED=1` to preselect extended permissions for new conversations on the PC and devices already allowed to use them. Check the mode before launch. Remote launches still require a passkey. This preference leaves resumed sessions and device permissions unchanged |

To suggest folders from a project directory, set the variable at launch.

```sh
RELAIS_PROJECTS_DIR="$HOME/projects" npm start
```

## Usage and costs

Opening **Usage** can invoke local CLI commands that contact providers. Results are cached briefly and may be incomplete. Claude Code uses a temporary interactive `/usage` session in an already trusted directory. It can leave a local entry. Relais never accepts a trust prompt on your behalf. OpenCode costs are local estimates based on recorded usage, grouped by UTC date.

For optional Baseten account totals, use a private executable owned by your user with mode `0700`. It must take no arguments, retrieve a credential from your own secure store and write only the value to standard output. Point `RELAIS_BILLING_HELPER` at its absolute path. Keep keys out of project files, arguments and logs. With OpenCode installed, the local server can request the current month's account totals directly from Baseten. These can differ from local estimates and final invoices.

With DSH installed, **Usage** counts tokens in local session logs. To also see the remaining DeepSeek credit, set `RELAIS_DEEPSEEK_HELPER` to the absolute path of a separate private executable (mode `0700`). It takes no arguments and prints only the API key for the account used by DSH. Keep the key in your secure store. The local server calls the [DeepSeek balance API](https://api-docs.deepseek.com/api/get-user-balance/) when you open or refresh the panel. It may reuse a reading less than a minute old. The balance covers the entire account. The browser receives the amounts and availability without the key.

In the [sample balance](demo/deepseek.png), 10.00$ in purchased credit and 2.50$ in granted credit leave 12.50$ available. The local token count covers DSH activity on this computer. Checking the balance does not enable paid summaries.

## Troubleshooting and updates

- **Browser locked**. Start Relais again with the same local account, runtime directory and browser profile. A bookmarked URL alone cannot unlock it
- **Tool unavailable**. Check the executable is on the launcher's `PATH`. If a browser and terminal disagree, compare their launch environments
- **Missing messages**. Refresh the history and check the terminal. Some tools only save a final response or delay writes
- **Build error**. Check `node --version` and install the native build prerequisites for your Linux distribution before retrying `npm ci`
- **Update**. Finish running tasks, stop the server, review incoming changes, then run `git pull --ff-only`, `npm ci` and `npm start`. Keep local settings and data outside the repository
