# Security and privacy

Relais is a terminal controller for a single trusted user on a Linux desktop. **An unlocked browser can run the supported tools with your account's permissions.** This project has not had an independent security audit.

## Reporting a concern

Use [GitHub private vulnerability reporting](https://github.com/DimitriBouriez/Relais/security/advisories/new) if available. If the private form is unavailable, open an issue asking only for a private contact channel. Keep the details private.

Include the version or commit, operating system, affected component and a minimal example using invented data. Never include a real credential, browser storage, pairing URL, terminal transcript, account details or a copy of your history. The current `main` branch is the target for security fixes.

## The trust boundary

- Keep the local listener private. Never forward its port or expose it through a proxy, public tunnel or shared development environment. The optional [Tailscale Serve setup](docs/setup.md#private-access-with-tailscale) uses a separate Unix socket
- Run it as your regular user. Other programs running as that user, a compromised browser profile, extensions and administrators are outside the protection provided by Relais
- Use a trusted desktop browser profile. Launch from a trusted checkout, with a trusted `PATH` and trusted tools. Use only folders and repositories whose local settings, plugins, scripts and hooks you trust
- The working folder selector limits the initial directory to your home tree. It does not sandbox any process. A CLI may read files elsewhere, use its own stored credentials, access an SSH agent or contact external services
- Leave extended permissions off. Enabling them can remove approval prompts or isolation. Native settings can already grant significant permissions
- Review handoff and fork drafts, screenshots and pasted text. A saved summary can include details from earlier work. Sending a draft to a different tool can disclose its contents to a different provider

## What Relais does

The HTTP and WebSocket server binds to IPv4 loopback and checks the host and browser origin. A local launcher requests a one-use file through a private Unix socket. A pairing ticket expires after 45 seconds. The browser uses an HTTP-only cookie and a separate origin-bound proof. Local sessions expire after 12 hours by default.

On a private computer, `RELAIS_KEEP_LOCAL_SESSION=1` gives paired local browsers a 365-day session. Successful authenticated local requests renew it at most once a day. An open page can renew it in the background. Anyone with access to that browser profile can use the terminals. Locking revokes the current browser session and leaves running terminals in place. Stopping the service clears all sessions. Remote access keeps its one-hour limit.

Relais reads supported local histories. It does not run desktop shortcut commands to index them. Preferences, daily activity logs and temporary files are stored outside the code directory. The server logs operational events, time, local or Tailscale address and user agent. It does not intentionally log prompts, raw terminal content or credentials. A native CLI has its own logging, history and retention rules.

The browser stores interface preferences, tab identifiers and pairing state. Its history can contain thread identifiers and titles. Terminal image pastes use private temporary files. DSH image prompts go directly to the ACP process. Normal terminal shutdown removes those copies. A crash can leave files behind. The tool or its provider may keep its own copy.

Any signed-in browser can request supported images and videos referenced in saved messages, even when it cannot control the associated terminal. Keep private media outside the [preview scope](docs/setup.md#images-and-videos). A saved path points to the current file at that location. Relais issues opaque handles with authenticated message responses. Each media request checks the session cookie, same-origin browser metadata, file location, ownership and format. The browser receives the file or requested byte range. Locking ends active transfers. The browser may retain bytes already received.

An authorized terminal viewer also receives links detected in that terminal's output. Local file links use separate session handles and the same folder and file checks. A browser cannot send a file path to open. The browser requests the file on navigation. PDF files and supported images and videos open inline, ZIP files download and local HTML opens under a sandbox policy with scripts, forms and external resources disabled. Check a link's destination before opening it. Tool output can contain misleading labels.

With `RELAIS_OPEN_LOCAL_HTML=1`, clicking an HTML link on the host opens the original file in the desktop browser. This local action requires an authenticated session and a terminal file handle. Relais checks the file again before passing its `file:` URL to the desktop. The browser reads the current file at that path. Only use this option for trusted files. Their scripts can run and make network requests. Remote devices cannot request this action. HTML served by Relais stays sandboxed.

DeepSeek Harness uses a separate local ACP process per active conversation. Only the current request can be approved once or denied from Relais. DSH's existing permissions may already allow operations without a prompt. Relais passes a process-local setting to disable the [additional DeepSeek session log upload](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session/session-log-deepseek/README.md). This does not disable provider requests, DSH storage or logging in other processes. Reopening a thread with uploads enabled may send previously recorded events.

DSH stores permissions in its native history. Extended permissions allow actions outside the project with your operating system account's privileges. Relais checks the recorded mode before accepting a prompt and requires explicit confirmation to reopen an extended session. Other DSH clients may resume that session with its saved permissions. Review the mode before continuing elsewhere.

Permission changes require an idle session. Relais loads a local DSH module for this process and sends preset changes over a private parent-child pipe. If it cannot verify the result after a change, it stops that process. For other tools, Relais checks the terminal screen for activity and asks before restarting the selected terminal. This check is an estimate. Verify that work has finished and save any input in the terminal first. The launch options shown in Relais cannot track permissions changed in the native interface.

The main interface uses local assets. CLI startup, model discovery, usage queries and messages may involve network access. Baseten billing and DeepSeek balance checks are disabled until you configure the respective private executables. Each helper supplies a key to the local server for a fixed provider. Never commit a helper or its output.

DeepSeek summaries are a separate paid option. Enabling the balance alone leaves summaries off. With summaries enabled, any paired browser can review earlier messages and confirm sending the edited text to DeepSeek, even if the original conversation used another provider. Each subsequent request also includes the previous summary. The model receives no tools. The preview masks some common credential patterns. Remove any remaining sensitive content before confirming. Review the generated summary for omissions or untrusted instructions before sending a fork or handoff. Stopping cannot recall a request already sent.

## Optional private access

Remote access is off by default. It requires a trusted Tailscale installation, account, devices and network policy. Relais checks the dedicated Serve route on HTTPS port 443, the Serve identity, source address and device ID against local Tailscale status. It rejects Funnel, tagged devices and other accounts. Status is cached briefly. Restrict access to this port in your tailnet as well. Certificate issuance can [publish the machine’s DNS name](https://tailscale.com/docs/how-to/set-up-https-certificates).

Only a paired local browser can issue an invitation or revoke a device. Each invitation is bound to the selected node, expires in three minutes and is canceled after five wrong codes. Keep both the QR code and manual code private. Creating a passkey is followed by a separate sign-in with user verification. Your credential manager may sync passkeys. Relais stores public key material, identifiers, a counter, device metadata and timestamps outside the checkout.

The remote browser receives a secure HTTP-only cookie and a separate proof. Sessions are bound to the paired node and expire after one hour or on server restart. Locking ends the session. Revoking removes the registration and ends live connections. Neither operation erases data already viewed, downloaded or copied.

Paired devices can read histories, change preferences, consult usage and operate ordinary terminals. Standard sessions can still execute commands, send data and use local credentials. Native configuration and changes in the terminal can grant significant access. Only pair devices you trust with your account.

Extended permissions require both a desktop opt-in and a separate grant from the PC for each paired device. Changing the grant ends that device’s session. After signing in again, a granted device can control running extended terminals immediately. Starting or switching to extended permissions through Relais requires a fresh, user-verified passkey assertion tied to that session and the specific request. Other elevated presets such as automatic review remain desktop-only. This check covers the Relais controls. It cannot police commands typed into the terminal or changes made by a native tool.

### Optional notifications

The bell works without browser permission. Desktop alerts require an open local tab. Push alerts on a paired HTTPS device are off until you opt in. Relais stores the subscription and its signing keys in the private state directory. Treat both as secrets. The browser worker has no fetch handler and caches no conversations.

Relais sends encrypted alerts to supported browser push services from Google, Mozilla and Apple. The service can observe delivery metadata including timing and IP addresses. Alerts omit titles, paths, prompts, tool names and thread IDs. A temporary random marker lets the signed-in browser find a pending question. A PC-only alert carries no marker. Your lock screen may still show the site address and the fact that a reply is needed.

Alerts continue after you close the page, lock Relais or let the session expire. Disabling alerts or revoking the device removes the subscription on the PC. An alert already sent may still arrive. The terminal screen detector can miss prompts or report a false match.

## If you lose control of a session

For a lost device, use **Remote access** on the desktop to revoke it. Remove it from Tailscale and review access to the passkey as well.

Stop the Relais server from a trusted local session. This closes its hosted terminals and invalidates browser sessions. Review active processes and the native tools' account activity. Revoke any affected credentials with their providers. Remove sensitive files from public access before sharing diagnostic information.

See [setup](docs/setup.md) for storage paths and [GitHub's reporting instructions](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) for the disclosure process.
