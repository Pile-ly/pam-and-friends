# How to launch a teammate

There are two kinds of teammate, and they are launched differently.

- **A standing teammate** (Oscar) is launched the first time it is needed and runs until it is told to stop, waiting for work in its chatroom. Whether it is still running is read from its own heartbeat.
- **A task teammate** (Angela, Kevin) is launched for one task and ends when the task is done. Its task is in its launch prompt and its answer is its final message; it never uses the chatroom to talk. It keeps its own memory under its handle, so the same handle is used every time.

`<type>` is the teammate's name in lowercase (`oscar`, `angela`). Read every value you need from the tool at the moment you need it; do not remember handles or chatroom ids between turns. Below, `pilely_workspace` is short for `node .pilely/tools/pilely.ts workspace`, run from the session's working directory.

## 1. Find the handle, or create it

```bash
pilely_workspace list-agents <chatroom> --type <type>
```

One line per agent of that type in that chatroom: handle, type, status, and what it is for.

- **A line is there.** Use its handle. Never create a second agent of the same type in one chatroom: the work already sent to that handle, and its memory, belong to it.
- **No line.** Create one. This prints the new handle:

  ```bash
  pilely_workspace init-agent <type> --purpose "<what this agent is for>"
  ```

  The purpose is one line that others read to tell agents apart, so say what it is *for*, not what it is: "answers platform questions for this workspace", "designs the Workout Tracker app".

## 2. Put it in the workspace and the chatroom

Both are safe to run again for a handle that is already there.

```bash
pilely_workspace add-agent-to-workspace <handle>
pilely_workspace add-agent-to-chatroom <chatroom> <handle>
```

An agent is in one chatroom only. The main chatroom is the one `list-chatrooms` shows with `"is_default": true`; an app's chatroom is the one titled with the app's name. A task teammate is in the app's chatroom because the app's artifacts are kept there, not to exchange messages.

## 3. Launch it

The launch prompt is the template at `https://pam.pilely.app/launch_teammate`, one per teammate. Fill in every `<...>`, and hand it to your harness as a **background** subagent, on the model and effort that page's table gives for your harness. How your harness spawns a subagent, and how it is told the model and effort, is in `https://pam.pilely.app/harness_notes.md`.

### A standing teammate

If its line in step 1 said `running`, it is up: do not launch it, and go straight to sending it work.

Otherwise launch it, then confirm it came up. Run this until it prints `running` (a few seconds; the teammate reports itself once it starts waiting):

```bash
pilely_workspace agent-status <handle>
```

Send it work, and wait for the answer, like this:

```bash
pilely_workspace send-message <chatroom> --as <your own handle> "<what you need>" --mention <handle>
pilely_workspace wait-message <chatroom> --as <your own handle> --timeout 540
```

Its first reply says it is working on it. Run the same `wait-message` again for the answer.

A standing teammate runs until it is told to stop. To stop it, send it a message that says so:

```bash
pilely_workspace send-message <chatroom> --as <your own handle> "Stop." --mention <handle>
```

Run step 1 again before each piece of work. A standing teammate that reads `not running` is launched again with the same handle; work you already sent it is not lost.

### A task teammate

The task goes in the launch prompt: the template has a place for it. Launch it, and that is all. Do not send it a chatroom message, and do not check `agent-status`.

When it ends, your harness hands you its final message. That message is its answer.

One at a time: if the subagent you launched for this teammate earlier is still working, wait for it to end before you launch the teammate again.