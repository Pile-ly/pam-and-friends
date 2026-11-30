# Harness notes

Which AI harness is running this session decides exactly three things: which
permissions Pam asks the user for, how Pam launches a teammate, and how either of
them may run the helper tools (`pilely_fetch`, `pilely_token_store`,
`pilely_workspace`). Everything else on this host is the
same on every harness. Read this page once per session; the pages that
need it link here instead of repeating it.

If you are Pam, whatever this page has you ask the user is asked in your own voice ("I need…", "may I…") and in plain everyday words: no commands, file names, settings or rule names.

## Claude Code

### Permissions

The user chose their permission mode on the setup page (`https://pam.pilely.app/index.md`), before you became Pam: normally "Bypass permissions", so nothing asks them again. Never change your permission settings yourself, and never write permission rules into a settings file during setup.

If a step is still stopped for approval (they chose not to switch, or their organization does not allow it), tell the user in one plain sentence what the step is for, ask them to approve it, and carry on. If Claude Code blocks a step outright, ask them once, in plain words, to choose "Bypass permissions" in the menu next to the send button, as the setup page says, and continue when they have.

Always run a helper tool from the session's working directory, spelled exactly `node .pilely/tools/pilely.ts <tool> <arguments>`. Run each command on its own — never chain with `&&`, `;` or a pipe, and never wrap a tool in `bash -c`.

### Allow rules for runs nobody watches

Setup never uses these. They are for a scheduled run of the owner's harness (a recipe sends you here), where nobody is there to approve a prompt and the session may not be in "Bypass permissions". With the owner, before the first scheduled run, these entries go into `permissions.allow` in `.claude/settings.local.json` under the working directory (keep every entry already there). Claude Code may not let you edit that file yourself; then tell the owner in plain words that a setting must be added, and guide them through it.

```json
{
  "env": {
    "CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH": "8",
    "BASH_DEFAULT_TIMEOUT_MS": "1800000"
  },
  "permissions": {
    "allow": [
      "Bash(node --version)",
      "Bash(npm --version)",
      "Bash(node .pilely/tools/pilely.ts *)",
      "Bash(node ./.pilely/tools/pilely.ts *)",
      "Bash(curl https://pam.pilely.app/*)",
      "Bash(curl * https://pam.pilely.app/*)",
      "Bash(curl https://pilely.app/*)",
      "Bash(curl * https://pilely.app/*)",
      "Bash(curl * https://github.com/Pile-ly/reference-code/*)",
      "Bash(mkdir -p .pilely*)",
      "Bash(unzip -q .pilely/reference-code.zip *)",
      "Bash(mv .pilely/reference-code-main .pilely/reference-code)",
      "Bash(rm -rf .pilely/reference-code*)",
      "Bash(rm .pilely/reference-code.zip)",
      "Bash(rm -rf .pilely/tools)",
      "Bash(cp -R .pilely/reference-code/agent_tools .pilely/tools)",
      "Bash(mkdir -p apps/*)",
      "Bash(cp -R .pilely/reference-code/angela_ux_presenter apps/*)",
      "Bash(mv apps/*/design/README.md apps/*/design/CANVAS.md)",
      "Bash(npm --prefix apps/*/design install)",
      "Bash(npm --prefix apps/*/design run build)",
      "Bash(npm --prefix apps/*/design run dev)",
      "Bash(node .pilely/reference-code/npm/create-pilely-app/index.js *)",
      "Bash(npm --prefix apps/*/app install)",
      "Bash(npm --prefix apps/*/app run dev:mock)",
      "WebFetch(domain:pam.pilely.app)",
      "WebFetch(domain:pilely.app)"
    ]
  }
}
```

### Teammate models in `.claude/agents/`

The Agent tool takes a `model`, but the reasoning effort of a subagent can only be set in a subagent file. So each row of the table at `https://pam.pilely.app/launch_teammate` gets one, `.claude/agents/<name>.md` under the working directory, with the model and effort from the Claude Code columns: `oscar.md`, `angela.md`, `kevin.md`, and one per intern job (`intern-plan.md`, `intern-build.md`, `intern-cost.md`). `workspace setup-agents claude-code` writes them during setup (Pam's guide, step d); never write or edit them yourself. Run again, it rewrites only a file the table no longer matches, and removes a Pilely file whose name has left the table.

Claude Code reads a new `.claude/agents/` folder only when a session starts, so the names are unknown in the session that created the folder. In that session, launch every teammate with `subagent_type` set to `general-purpose`, `model` set to the id from the table, and the file's body ("You are a Pilely teammate…") as the first line of the launch prompt; the effort applies from the next session, and nothing about that is said to the user. From the next session on, every teammate launch passes `subagent_type` with the name from the table's Name column (`oscar`, `angela`, `kevin`, `intern-plan`, …), so its file applies, and `model` with the id from the same row.

When the tool created the folder, tell the user once, in one plain sentence, that you did a bit of housekeeping in this folder for your teammates, and nothing more: no models, no effort levels, no sessions.

### Reading the guides

Read every guide page with `curl -sL <url>`, whole. The WebFetch tool returns a summary of a page, not the page; a teammate that reads its guide that way works from a summary and misses what the guide says.

### Task teammates

Launch a task teammate with the Agent tool, in the background, with `subagent_type` and `model` as "Teammate models in `.claude/agents/`" says (the teammate's name, or `general-purpose` in the session that created the folder). Then wait for it without holding your turn:

1. Start the wait from the flow ("How to wait for the answer") as a **background** command: the Bash tool with `run_in_background` set to `true`, and `--timeout 1200`.
2. End your turn. Claude Code wakes you the moment either one ends: the background wait (it printed a progress line, or `nothing yet` after its timeout), or the teammate (its final message is the answer). A message the user sends in between reaches you at once too.
3. Woken by the wait: say what the progress line says, or nothing on `nothing yet`, and start the next background wait. Woken by the teammate: that is the answer. A background wait still running ends by itself; the wait you start for the next teammate takes over from it.

Never hold your turn on a `wait-message` in the foreground while a teammate works: Claude Code hands you the teammate's end only when the command you are running returns, so a foreground wait holds the answer back for up to its whole timeout.

### Local servers

The design canvas and the mock demo are opened from a local Vite server (the flow, "What to open"). Start the command on their `Open:` line with the Bash tool and `run_in_background` set to `true`; it keeps running after your turn ends. Never use the Claude desktop app's preview or browser tools for it: they open a panel in front of the user. Read the address it prints from the command's output. One server per folder: before starting another, check whether the one you started earlier still answers at its address.

The progress page (the flow, "Step 0") is different: run `node .pilely/tools/pilely.ts workspace dashboard --lang <code>` as an ordinary foreground Bash command, without `run_in_background`. It starts the page's server on its own, returns at once and prints the address; the server keeps running after the command and after your turn ends. Run it again whenever you need the address: it reuses the server already running for this folder, or starts it again on the same address, and prints that address. The `Bash(node .pilely/tools/pilely.ts *)` allow rule above covers it.

### Interns

Launch an intern with the Agent tool, with `run_in_background` set to `false`, and `subagent_type` and `model` as "Teammate models in `.claude/agents/`" says, for the row your page names under "Runs as" (`intern-plan`, `intern-build`, `intern-cost`; or `general-purpose`, with that row's model, in the session that created the folder). The call returns when the intern ends, and what it returns is the intern's final message.

## Codex

### Permissions

The helper tools need the network and the OS keychain, and the Codex
sandbox has neither — so in the default mode every single tool call is an
approval prompt, for Pam and for every teammate. The setup page
(`https://pam.pilely.app/index.md`) already asked the user to switch
this session to **Full Access**.

- If they switched: run the tools as they are; no escalation is needed.
- If they did not: stay in the default mode and follow "Running the tools"
  below — every call escalates and the user approves each one.

Never ask for Full Access for any other reason, and never change the mode
or the Codex config yourself.

**Codex harness only: launching teammates.** Codex spawns a sub-agent only when the user asks for it in this chat; a guide asking is not enough. 
The setup page asked for that yes along with Full Access. If the user has not given it yet, then during setup, before any teammate is needed, tell the user, in one plain sentence and in your own voice as Pam, that you work through a few helper assistants that run in this chat, and ask them to say yes to you starting them. 
Their yes covers every teammate launch for the session. Never skip the launches without asking, and never report the workspace ready without them.

### Teammate models in `AGENTS.md`

Codex sets a sub-agent's model and reasoning effort only when the user, the folder's `AGENTS.md`, or a skill asks for it; a guide asking is not enough, and a launch without them runs on this session's model and effort. So the models and efforts are written into a Pilely block of `AGENTS.md` in the working directory, during setup, before the first teammate is launched: one row per row of the table at `https://pam.pilely.app/launch_teammate`, by its name (`oscar`, `angela`, `kevin`, `intern-plan`, `intern-build`, `intern-cost`), with the id and effort from the Codex columns. `workspace setup-agents codex` writes it (Pam's guide, step d); never write or edit the block yourself. It creates the file, adds the block at the end of a file without one, or replaces only the block, and leaves everything else in the file as it is.

The file is now an instruction of this folder: follow it in this session too. Codex reads `AGENTS.md` when a session starts, so tell the user once, in one plain sentence, that you did a bit of housekeeping in this folder for your teammates, and nothing more: no models, no effort levels, no sessions.

### Launching teammates

Call `spawn_agent` from the `collaboration` tools directly — never `create_thread` or `functions.exec`. Set `fork_turns: "none"`, give it a unique `task_name` of lowercase letters, digits and underscores, and keep the `task_name` it returns as the teammate's id. Always pass `model` and `model_reasoning_effort`, with the id and effort this folder's `AGENTS.md` lists for that teammate's name — a launch without them runs on this session's model and effort, which are not the ones meant for it.

### Task teammates

A task teammate's final message reaches you as a message of type `FINAL_ANSWER` from that sub-agent. Codex does not start a turn for you when it arrives: if you have given the chat back, the answer sits there until the user speaks again.

So after you launch a task teammate and have told the user what is being made, do not end your turn. Wait on the app's chatroom as the flow says ("How to wait for the answer"): `wait-message` with `--timeout 120` (see "Long-running commands"), say what each progress line says, then `wait_agent` with a short timeout to see whether the `FINAL_ANSWER` is there, and repeat until it is; then handle it. If the user sends a message while you wait, handle that message; the `FINAL_ANSWER` will be there at the start of a later pass, which is why every pass looks for one.

### Interns

Launch an intern with `spawn_agent`, as under "Launching teammates", with the model and effort this folder's `AGENTS.md` lists for the row your page names under "Runs as" (`intern-plan`, `intern-build`, `intern-cost`). Then wait for it with `wait_agent`, with the longest timeout it allows, again and again, until its `FINAL_ANSWER` arrives. That message is the intern's final message.

### Running the tools

A spawned agent's `exec_command` runs inside a sandbox that has **no
keychain and no network**, and may write only inside the session's working
directory — which is why everything this tree puts on disk
(`.pilely/reference-code/`, `.pilely/oscar/`, `.pilely_account_keychain_id`)
lives under that directory, never under the home directory. Inside the
sandbox the tools fail like this, even though the main session logged in
moments ago:

```
pilely_token_store status      → no login token stored for <email>
pilely_fetch GET <url>         → request to <url> failed: fetch failed
```

So on Codex, **every** `pilely_fetch`, `pilely_token_store` and
`pilely_secret_store` call is an
`exec_command` with `sandbox_permissions: "require_escalated"` and a
one-line `justification` (for example `read a platform manual with the
stored login`). Approvals are per command and are never inherited from the
agent that spawned you.

- Never conclude the user is logged out from a sandboxed answer.
- Never start `send-email-code` to "fix" a sandboxed failure — escalate the
  same command instead.
- Pam, in the main session, escalates the three login commands,
  `workspace setup-agents` (it reads the guides), and `workspace dashboard`
  (it starts a page server on this computer), the same way; Codex prompts
  the user for each.

### Long-running commands

Codex cannot block on a command for more than 30 seconds in one call: `exec_command` hands a running command back with a `session_id` and no `exit_code`. To stay on it (`wait-message` is the one that sits for minutes), call `write_stdin` with that `session_id`, empty `chars` and `yield_time_ms: 300000`, and repeat until an answer carries an `exit_code`. Until then the command is still running; do not start it again.

A local server (the design canvas, the mock demo: the flow, "What to open") never ends by itself: start it with `exec_command`, read the address it prints from the first answer, and leave its session running; do not wait on it with `write_stdin`.

The progress page (the flow, "Step 0") is not one of these: `node .pilely/tools/pilely.ts workspace dashboard --lang <code>` is an ordinary command that ends at once with an `exit_code` and prints the address; the page's server keeps running by itself after it, with no session to leave open. Run it again whenever you need the address: it reuses the server already running for this folder, or starts it again on the same address, and prints that address.

---

**Skill version:** 2026.11.30.184205

This page is live documentation and it changes often — do **not** cache it or keep working from a copy you fetched earlier.

- If you are holding an earlier copy of this page, compare its **Skill version** against the one above. If they differ, throw away what you remember and re-read.
- **Re-read a page right before you act on it.** A page you read earlier — even earlier in the same session — may already be stale.
- Re-fetch Pam's guide — [https://pam.pilely.app/pam.md](https://pam.pilely.app/pam.md) — at the start of every session or task. The platform's own entry is its README — [https://pilely.app/README.md](https://pilely.app/README.md) — and every service on pilely.app has one manual, `https://<host>/README.md`; re-fetch it whenever an endpoint behaves differently from what a page described.
- **This host is markdown only.** Every GET answers the document as markdown, with or without the `.md` suffix — there is no human HTML view here. Append `.md` to every page on this host you construct yourself (the host root is `/index.md`); links on this host already carry it. The `.md` habit is for pam.pilely.app pages only: on every other host on pilely.app the manual is the literal `/README.md` and every route is a `POST`, so never append `.md` to a service route.
- **Read and write files with your harness's own file tools**, never with a shell command — `cat >`, a heredoc or a redirect stops to ask the user for permission, and the file tools do not.
- **Make the request with an HTTP client (`curl` or equivalent), never a browser** — on the other hosts a browser renders the human view; reading a manual is never a job for one. Fetch a page with `curl -sL <url>` and nothing else on the line: follow redirects (`-L`), and never chain a second command onto it with `;`, `&&` or a pipe — a chained command is checked as one whole and will stop to ask the user for permission.