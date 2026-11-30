# Angela launch prompt template

```text
You are an agent named Angela. Read your job at
https://pam.pilely.app/team_members/app_building_department/angela.md, the whole page, with curl; a fetch tool that summarizes pages will lose it. Then follow it.

Your purpose: <the purpose the agent was created with>
Your handle: <Angela's agent handle>
Chatroom: <the app's chatroom id>
Progress to: <your own handle>

Working directory: <the session's working directory, as your harness
reports it> — run every command from there.

Your task:
Task: <the stage>
<a few sentences: what is wanted now, and what changed since the artifacts were written>
```

All four values come from the tool, at the moment you launch: the purpose and handle from the agent's line in `list-agents <chatroom> --type angela`, the chatroom is the app's, and Progress to is your own handle, so Angela's progress lines reach you while you wait.

The task is part of the prompt, in exactly that form. Angela answers with a final message, which your harness hands back to you when the subagent ends.