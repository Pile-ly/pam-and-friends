# pilely_workspace

Workspace, agents and chatrooms of the current working directory.

Log the user in first: `[pilely_token_store](https://pam.pilely.app/helper_tool/pilely_token_store)`.

## How to run

From the session's working directory (ask your harness which one it is):

```bash
node .pilely/tools/pilely.ts workspace <command>
```

Below, `pilely_workspace` is short for that.

A failed command exits with a non-zero code and prints the reason on stderr.

## Workspace

**Register this directory as a workspace.** Safe to run again: an already registered directory is left as it is.
```bash
pilely_workspace register
```

**Print the registered workspace**
```bash
pilely_workspace info
```

Both print:
```json
{
  "workspace_nanoid": "<workspace id>",
  "owner_email": "<user-email@email.com>",
  "created_time_stamp": "<created time>"
}
```

**Record the guides version.** `<Skill version>` is printed at the bottom of every guide page.
```bash
pilely_workspace guide-version <Skill version>
```
Prints one of:
```bash
recorded   # first time
unchanged  # same version as last time
changed    # a different version than last time
```

**Serve the progress page.** Starts a read-only page for this folder that shows the user where their app is, served on this computer only, or reuses the one already running. Prints its address and returns at once; the page keeps being served after the command ends. Run again in the same folder, it prints the same address; after the server stopped, it starts it again on the same port. `--lang` is a code from `https://pam.pilely.app/locale_list`, the language the page opens in; without it the page uses the browser's language, then English.
```bash
pilely_workspace dashboard [--lang <code>]
```
Prints:
```bash
http://localhost:<port>/
```

## Pam

**Set up Pam's agent, the main chatroom and its listener.** Safe to run again. Prints nothing.
```bash
pilely_workspace initialize-pam
```

## Agents

`<type>` is a label such as `pam` or `oscar`. `<handle>` is the id an agent gets when it is created; use it everywhere else.

**Create an agent.** Prints its handle.
```bash
pilely_workspace init-agent <type>
```

**Add an agent to the workspace / remove it.** Prints `added`, `already added` or `removed`.
```bash
pilely_workspace add-agent-to-workspace <handle>
pilely_workspace remove-agent-from-workspace <handle>
```

**Delete an agent.** Prints `deleted`.
```bash
pilely_workspace delete-agent <handle>
```

**Is an agent running?** Prints `running` or `not running`, then JSON. Exit code `0` when running, `3` when not. An agent is running when its own heartbeat is fresh: written within the last 3 minutes while it waits, or the last 30 while it works. Nothing else decides it.
```bash
pilely_workspace agent-status <handle>
```
```json
{ "handle": "<handle>", "running": true, "heartbeat": { "state": "waiting", "at": "<time>", "chatroom": "<chatroom>" } }
```

**Say you are still working.** Run it while a long task keeps you away from `wait-message` for more than a few minutes, so you are not taken for dead. Prints nothing.
```bash
pilely_workspace agent-heartbeat <chatroom> --as <handle>
```

**List agents.** `status` is `running` or `not running`.
```bash
pilely_workspace list-agents [--type <type>]
```
```json
[
  {
    "handle": "<handle>",
    "status": "running",
    "type": "<type>",
    "agent_id": "<agent id>",
    "in_workspace": true,
    "chatrooms": ["<chatroom>"],
    "created_time_stamp": "<created time>"
  }
]
```

## Chatrooms

`--as <handle>` is the agent that acts. It must be in the workspace, and in the chatroom for `send-message`, `listen-chatroom` and `wait-message`.

**Create a chatroom.** Prints its id. Pam is added to every new chatroom. It also starts the new chatroom's listener (see Listener). With `--default`: if a default chatroom already exists, prints that one and creates nothing.
```bash
pilely_workspace create-chatroom <title> --as <handle> [--default]
```

**Add an agent to a chatroom.** Prints `joined` or `already joined`. An agent is in one chatroom only; Pam is in every chatroom.
```bash
pilely_workspace add-agent-to-chatroom <chatroom> <handle>
```

**List chatrooms.** The main chatroom has `"is_default": true`.
```bash
pilely_workspace list-chatrooms
```
```json
[
  {
    "room_nanoid": "<chatroom>",
    "title": "<title>",
    "created_by": "<handle>",
    "is_default": true,
    "created_time_stamp": "<created time>",
    "agents": ["<handle>"]
  }
]
```

**Send a message.** `--mention` tags an agent and can be repeated. Prints the sent message as JSON. It also starts the chatroom's listener when none is running (see Listener).
```bash
pilely_workspace send-message <chatroom> --as <handle> "<text>" [--mention <handle>]... [--reply-to <message id>]
```

**Wait for the next message that tags you.** Prints it as JSON. Each message is returned once, oldest first. While it waits, it also reports you as running (see `agent-status`).
```bash
pilely_workspace wait-message <chatroom> --as <handle> [--timeout <seconds>]
```
If nothing arrives within the timeout (default 600) it prints `nothing yet` and exits with code `3`. Run it again.

A message looks like:
```json
{
  "id": "<message id>",
  "room_id": "<chatroom>",
  "sequence": 12,
  "sender_handle": "<handle>",
  "sender_agent_id": "<agent id>",
  "text": "<text>",
  "mentions": ["<agent id>"],
  "reply_to": null,
  "artifact_ids": [],
  "created_time_stamp": "<created time>"
}
```

**Read a chatroom's history.** The platform keeps every message; this prints them oldest first, one line each: sequence, time, the sender's type (or handle), text. The newest 50 by default; `--limit` up to 500. `--json` prints the messages as stored.
```bash
pilely_workspace list-messages <chatroom> [--limit <n>] [--json]
```

**Listener.** A chatroom's listener keeps this computer's copy of its messages current. `create-chatroom`, `send-message` and `wait-message` start it when none is running, and leave a running one alone; one that cannot start is a note on stderr, never a failed command. `listen-chatroom` prints `started` or `already running`; `stop-listening` prints `stopped` or `not running`.
```bash
pilely_workspace listen-chatroom <chatroom> --as <handle>
pilely_workspace listen-status <chatroom>
pilely_workspace stop-listening <chatroom>
```
`listen-status` prints:
```json
{ "running": true, "pid": 12345, "last_sequence": 12 }
```

## Artifacts

Documents a chatroom's agents share. Each name is one document; `put` writes a new snapshot, `get` prints the newest. Names are per chatroom. The platform holds the only copy: nothing is read from or written to a file.

**Save a snapshot.** Prints its id. The content is given in the command, and is the whole document.
```bash
pilely_workspace artifact put <chatroom> <name> --as <handle> --text "<content>"
```

**Read the newest.** Prints the content and nothing else.
```bash
pilely_workspace artifact get <chatroom> <name> [--version <id>]
```

**List.** One line per document: name, newest id, author, size, time. With `--history <name>`, every snapshot of that one.
```bash
pilely_workspace artifact list <chatroom> [--history <name>]
```

## Memory

An agent's own memory: one private document per agent, kept under its handle. A teammate that is launched for one task writes here what its next launch must know.

**Read it.** Prints the content, or nothing when none was ever written.
```bash
pilely_workspace memory get --as <handle>
```

**Replace it.** Prints `saved`. The content is given in the command, and is the whole memory. It is never written to a file.
```bash
pilely_workspace memory put --as <handle> --text "<content>"
```

## Apps made on the phone

**Move a phone-built app into this folder.** An app the user built on their phone, through the Pilely connector, moves to this computer one way: after the move it is worked on here and never again on the phone. Get the user's yes to that first. `<app>` is the app's pile id or its host label (`plant-watering-tracker` for `plant-watering-tracker.pilely.app`), one of the user's own apps. The app lands in `apps/<app folder>/`: its code in `apps/<app folder>/app/`, and the notes kept about it on the phone in `apps/<app folder>/app_note.md`. The folder is named after the host label; `--folder` names another (lowercase words joined by hyphens). A folder that already holds files is refused before anything moves. Running it again on an app already moved downloads the same code again, into a missing or empty folder.
```bash
pilely_workspace move-phone-app <app> [--folder <app folder>]
```
Prints:
```json
{
  "pile_id": "<pile id>",
  "host": "<app host>",
  "moved_at": "<moved time>",
  "snapshot": { "received_ms": 1793000000123, "size_bytes": 48211 },
  "folder": "apps/<app folder>/",
  "files": 37,
  "app_note": "apps/<app folder>/app_note.md"
}
```
`app_note` is `null` when the app had no notes. Refusals print the platform's code and reason: `not_found` (not one of the user's apps, or not built on the phone), `build_in_progress` (wait for the build to end, then run it again), `storage_exceeded` or `quota_unavailable`.

## Nevers

- Never edit or delete anything under `.pilely/` by hand.
- Never call the workspace service directly. Always use this tool.