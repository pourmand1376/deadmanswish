# Dead Man's Wish

A self-hosted, open-source digital legacy tool for Google Apps Script. Keep a plain-text copy of your wishes privately in your own Google Drive, receive check-in reminders, and ask a trusted person to independently verify your death before a public snapshot is released. No server, subscription, database, or particular note-taking app is needed.

**Inactivity is not evidence of death.** Nothing is published automatically based on inactivity alone. A trusted verifier must investigate independently and explicitly authorize publication. Choose and inform this person in advance; a compromised email account or dishonest verifier can authorize release.

## Important limitations

- This is not a legal will, emergency service, death-detection system, or guaranteed delivery mechanism. Consult a professional for legal documents. Maintain independent backups and tell trusted people how to find them.
- Google controls account availability, Apps Script, Drive, Gmail, quotas, authorization, and trigger execution. Inactive-account policies, disabled accounts, expired permissions, outages, quota exhaustion, or future product changes can prevent reminders and publication. There is no uptime or delivery guarantee; test periodically and review [Google's quotas](https://developers.google.com/apps-script/guides/services/quotas) and [inactive account policy](https://support.google.com/accounts/answer/12418290). There is no separate infrastructure charge, but Google account limits apply.
- Content is plain text (up to 50,000 characters), not attachments, formatting, images, or arbitrary Drive files. You can paste text or import the text of a Google Doc you can access. Imports are copies and do not follow later document changes.
- Drafts, snapshots, configuration, and audit history are stored in the owner's Google account, not end-to-end encrypted. Anyone with access to the account, script project, script properties, or private Drive files can read or alter them. Never share the script project or its files. Check your Drive and organization sharing policies; this application does not grant public Drive permissions.
- The public web app executes as the owner. Its owner secret is a credential with full control; use a unique, randomly generated secret with at least 32 characters, keep it out of URLs and shared devices, and do not reuse it. Check-in and verification links are also credentials: anyone holding one can perform its action. Email, browser history, extensions, and link forwarding can expose links. Use a separate, trusted verifier account, and secure all mailboxes with strong authentication.
- A public release can be copied immediately. Revoking it stops future access through this app but cannot erase copies, caches, screenshots, or search indexes. Public access to the web app may be restricted by organizational policies.

## Deploy your own instance

No command line, installs, or separate HTML file are needed. Use a **personal Google account**: organizational policies may block anonymous web apps or required permissions.

1. Open [DeadMansWish.gs](DeadMansWish.gs) in this repository and copy its entire contents. At [script.google.com](https://script.google.com/), create a new project, replace the contents of `Code.gs` with what you copied, and save.
2. Generate a unique random secret of at least 32 characters using a password manager. In the project, open **Project Settings → Script Properties**, add `ADMIN_SECRET` with that secret as its value, and save. Never put it in source code or share the project.
3. Choose **Deploy → New deployment → Web app**. Set **Execute as: Me** and **Who has access: Anyone** (including anonymous visitors), then deploy. Review and grant the requested permissions as the account that owns the instance. Gmail and Drive permissions allow sending reminders and maintaining private files; Docs access allows optional imports. Apps Script infers permissions from the code. Copy the `/exec` URL, not the editor's test `/dev` URL. This public URL is also the eventual release page. Do not grant anyone edit access to the script.
4. Open the `/exec` URL, enter your secret, and open the setup wizard. This initializes state and creates one hourly trigger if needed; reopening it does not reset an existing instance. Enter your email and a different trusted verifier's email. Optionally add one publication-notification address. Choose the reminder interval and inactivity threshold in days; paste your wishes or import a Google Doc by its ID (the portion between `/d/` and `/edit` in its URL). Preview, then save. Saving restarts the inactivity clock and invalidates outstanding links.
5. Start with **dry run** enabled. No emails or publications are sent in dry run. For an end-to-end test, use a short threshold, non-sensitive test content, dry run disabled, and a cooperative verifier. Test reminders, check-in, cancellation, confirmation, public release, and revocation. Then replace the test content, choose your real intervals, and save. Leave dry run disabled only when ready.

To update, replace the project's code with the latest `DeadMansWish.gs`, save, and create a new version of the existing deployment in **Deploy → Manage deployments**. The bundle contains both the server code and HTML; do not add `Code.gs` or `Index.html` separately.

The hourly trigger is approximate, not a deadline. Set the inactivity threshold comfortably longer than the reminder interval to allow time to respond. The verifier receives a link after the threshold and must click through and confirm explicitly. If no verifier is configured, publication is blocked. The owner continues to receive reminders while verification is pending. A check-in cancels pending verification and invalidates prior links. The wizard displays the current check-in link; after using it, use a later reminder or reopen the wizard for the new link.

To disable monitoring, turn on dry run and save; this also cancels pending verification. To stop the service entirely, delete its trigger in Apps Script, remove the web app deployment, and delete the script and its private Drive files. A published release must be revoked in the wizard first if it should immediately stop being served. To rotate a compromised owner secret, replace `ADMIN_SECRET` in Script Properties and save the settings again using the new secret. This invalidates existing links; anyone who may have seen published content may retain a copy.

## Architecture and operations

The public Apps Script web app serves a single HTML interface. Only `request` is callable from the client; internal functions end in `_`. Owner operations require the secret; the public endpoint returns only the published snapshot. HTML renders all content as text, not executable markup. The app creates private text files in the owner's Drive and never changes their sharing permissions. The draft is separate from the published snapshot; configuration, state, link nonces, and the most recent 100 audit events live in Script Properties. Audit events intentionally omit message content and link tokens.

The state machine is `unconfigured → active → pending → published`. Saving settings pauses monitoring before writing a draft and then starts a new active period. A periodic hourly trigger sends reminders and moves an inactive instance to `pending`. It emails a verifier a purpose-bound HMAC link; check-in and verification capabilities are different and invalidated by nonce rotation. Following a link alone does nothing: the visitor must press a confirmation button. The verifier may publish only while pending, with dry run off and a configured verifier. A script lock serializes changes, and publication writes a separate snapshot before marking it public. Repeated confirmation cannot publish twice. An owner may revoke a release and restart monitoring. A crash can leave an unused private snapshot; it is not publicly served.

Email failures are logged in Apps Script execution logs and retried at the next hourly trigger; reminders and verification requests are spaced by the configured interval after successful sends. Notification delivery is best effort and may duplicate if execution fails after sending but before recording success. A pending verifier request is retried similarly. The audit log is bounded and is not tamper-proof; failures can also be inspected under **Executions** in the Apps Script editor. If a save fails, monitoring remains paused: fix the error and save again. Verify triggers, permissions, quotas, spam folders, and the deployment URL when troubleshooting.

The verifier link proves possession of a link sent to the configured mailbox, not identity or death. The verifier is responsible for independent evidence and should decline to act if uncertain. No private content is sent in reminder or verification emails. There is no automatic expiration on outstanding links beyond nonce rotation, successful use, settings changes, or revocation; treat them as secrets.

## Tests

With Node.js installed, from the repository root run `node --test tests/app.test.js`. The tests use in-memory Apps Script service mocks and require no packages. They cover the privacy and publication lifecycle, but do not replace testing a real deployment, Google permissions, email delivery, or time-driven triggers. After editing `Code.gs` or `Index.html`, run `node build-single-file.js` to regenerate the copy-and-paste bundle.

## License

[MIT](LICENSE).
