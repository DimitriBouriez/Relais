# Running Relais on Linux

[Overview](../README.md) · [Français](setup.fr.md) · [Security](../SECURITY.md)

## First launch

Use a regular Linux desktop account. You need Git, Node.js 22.13 or later with built-in SQLite, npm, a recent desktop browser and either `gio` or `xdg-open`. Building the native terminal module from source may require Python 3, make, a C++ compiler and matching Node headers.

Run your chosen tool once in a trusted folder. Make sure its login works in the terminal. Relais looks on your `PATH` for `codex`, `claude`, `agy` and `opencode`. You can install any subset. Tools that depend only on an API key exported in your shell may need their own supported credential store. Relais passes a limited set of environment variables to child processes.

```sh
git clone https://github.com/DimitriBouriez/relais.git
cd relais
npm ci
npm start
```

Keep the first process running. Starting again with the same settings opens the running instance. After a reload, an expired session or a server restart, run `npm start` to pair again. Keep the old browser tab open if you want to return to a specific thread.

- `npm start -- --server-only` runs in the foreground without opening a browser
- `npm start -- --open` opens an existing server through the local launcher
- `Ctrl+C` in the server terminal shuts down Relais and its hosted terminals

## Working with threads

Use `Alt+N` for a new conversation and `Ctrl+K` to switch. Choose a working folder inside your home directory. Models and reasoning options vary by tool, version and provider. The default comes from the thread or the tool. A live session may open a native selector.

A middle click closes the tab, leaving a running terminal in **Active terminals**. Stop it explicitly when finished. Unsaved drafts belong to this page and can be lost when closing, locking or reloading it. A saved thread can be resumed later if the CLI supports it. Close any other terminal using the same thread before resuming here.

Chat follows the tool's saved messages. A status indicator estimates activity from the terminal screen. Open **Terminal** for the authoritative screen or to answer a prompt. Paste or attach up to four PNG, JPEG or WebP images, up to 16 MiB combined, where supported by the tool. When handing off, Relais prepares up to ten recent messages, limiting their text to 28,000 characters. Review the draft, working folder and destination before sending.

## Local data

| Data | Default location |
| --- | --- |
| Codex | `$CODEX_HOME` or `$HOME/.codex`, including session files |
| Claude Code | `$CLAUDE_CONFIG_DIR` or `$HOME/.claude`, including project transcripts |
| Antigravity | `$HOME/.gemini/antigravity-cli`, including summaries and supported transcripts |
| OpenCode | `opencode/opencode.db` under `$XDG_DATA_HOME` or `$HOME/.local/share` |
| Pins, renamed titles and thread links | `choix.json` under `$XDG_STATE_HOME/relais-web` or `$HOME/.local/state/relais-web` |
| Operational logs | Daily files under `logs` in the state directory |
| Launcher socket, temporary links and attachments | `$XDG_RUNTIME_DIR/relais-web` or `$HOME/.cache/relais-web` |
| UI preferences, tab IDs and browser pairing | Local browser storage and session cookie |

The server builds an in-memory index and reads messages in pages. It does not import history into Git. Native tools still create and update their own files. Relais expects supported local storage formats, including OpenCode's v2 tables. History support depends on the installed version.

## Optional settings

Set these in your own shell or a private user service, outside the checkout. Use absolute paths. Restart with the same settings only after checking for active terminals. Relais does not read a project `.env`.

| Variable | Effect |
| --- | --- |
| `RELAIS_PORT` | Local port, default `47891`. The host stays on loopback |
| `RELAIS_STATE_DIR` | Private preferences and logs directory, owned by your account with mode `0700` |
| `RELAIS_RUNTIME_DIR` | Private socket and temporary directory, also `0700` |
| `RELAIS_PROJECTS_DIR` | Suggest folders up to two levels below a project root |
| `RELAIS_DESKTOP_DIR` | Read recognized thread shortcuts from a desktop directory. The indexer never executes shortcut commands |
| `RELAIS_AGY_LABEL` | Display name for the main Antigravity profile |
| `RELAIS_AGY_SECOND_HOME` and `RELAIS_AGY_SECOND_BIN` | A separate home directory and a trusted executable that runs the second Antigravity profile. Configure both together |
| `RELAIS_AGY_SECOND_LABEL` | Display name for the second profile |
| `RELAIS_AGY_SECOND_IMAGES` | Optional existing attachment directory visible to the second profile |
| `RELAIS_USAGE_DIR` | A folder already trusted by Claude Code for reading usage. Defaults to `$HOME/Documents` |
| `RELAIS_BILLING_HELPER` | Private executable for optional Baseten billing |
| `RELAIS_ALLOW_EXTENDED` | Leave unset for normal tool settings. Setting `1` exposes a per-launch choice that can disable safeguards |

To suggest folders from a project directory, set the variable at launch.

```sh
RELAIS_PROJECTS_DIR="$HOME/projects" npm start
```

## Usage and costs

Opening **Usage** can invoke local CLI commands that contact providers. Results are cached briefly and may be incomplete. Claude Code uses a temporary interactive `/usage` session in an already trusted directory. It can leave a local entry. Relais never accepts a trust prompt on your behalf. OpenCode costs are local estimates based on recorded usage, grouped by UTC date.

For optional Baseten account totals, use a private executable owned by your user with mode `0700`. It must take no arguments, retrieve a credential from your own secure store and write only the value to standard output. Point `RELAIS_BILLING_HELPER` at its absolute path. Keep keys out of project files, arguments and logs. With OpenCode installed, the local server can request the current month's account totals directly from Baseten. These can differ from local estimates and final invoices.

## Troubleshooting and updates

- **Browser locked**. Start Relais again with the same local account, runtime directory and browser profile. A bookmarked URL alone cannot unlock it
- **Tool unavailable**. Check the executable is on the launcher's `PATH`. If a browser and terminal disagree, compare their launch environments
- **Missing messages**. Refresh the history and check the terminal. Some tools only save a final response or delay writes
- **Build error**. Check `node --version` and install the native build prerequisites for your Linux distribution before retrying `npm ci`
- **Update**. Finish running tasks, stop the server, review incoming changes, then run `git pull --ff-only`, `npm ci` and `npm start`. Keep local settings and data outside the repository
