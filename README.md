# Narsil Mastermind

A voice assistant for Claude Code, for one person on Windows. From one window it orchestrates sessions across repositories (the rules of narsil-boss), facilitates projects (the actions of narsil-idea), and approves permissions and answers Claude's questions by voice. All the work still happens in Claude Code, on the Claude subscription.

It is at its third step: the hub and the mod work; the window and the voice come next. The project record, with the brief, ideas and plan, is in `docs/project/PROJECT.md`.

## Install

In Claude Code, on Windows, with Node.js installed:

```
/plugin install narsil-mastermind --marketplace davshn/narsil-mastermind
```

## Layout

| Part | Where | What it does |
| --- | --- | --- |
| The mod | `.claude-plugin/`, `hooks/` | Runs inside each Claude Code session: starts the hub, reports the session and its tool calls, waits for your voice on permissions and questions while the window is open, and submits the prompts you dictate. |
| The hub | `hub/server.mjs`, `hub/registry.mjs` | One local server per computer, on `127.0.0.1` only, that the mods report to and the window reads from: sessions, work-map events, and permissions and questions waiting for a reply. |
| The window | `app/` | The Electron app. Today it opens an empty page. |

## The mod

Every session with the mod does this on its own:

- **Starts the hub.** When the hub is not up, the session starts it hidden through PowerShell's `Start-Process`, so it outlives the session. The token is made once and kept in the mod's store, so every session sends the same one.
- **Reports the session** every 5 seconds and at each turn's start and end: `working` during a turn, then `done`, `error` or `idle`, and `waiting` while it waits for you. A subagent's turn does not count.
- **Reports each tool call** to the work map with the tool's name and a short label: a file's name, the description Claude gave a command or an agent, or a web address's host. A command, a file's contents, a search pattern or a query never leaves the session; an MCP tool shows its name only.
- **Permissions.** When Claude Code is about to ask for a permission and the window is open, the session waits up to 30 seconds for your yes or no by voice; then the usual prompt shows for you to click. With the window closed, the usual prompt shows at once. Only a plain yes or no counts: a hub that is down, slow or answers anything else leaves it to the usual prompt.
- **Questions.** Claude's questions (AskUserQuestion) follow the same rule; a spoken reply counts only when it answers every question.
- **Dictated prompts.** While the session is idle, it takes the prompts queued for it in the hub and submits them in order, as if you had typed them. During a turn they wait in the hub.

`/mastermind` says whether the hub is up.

## The hub

Whoever starts the hub sets its environment:

| Variable | Default | What it is |
| --- | --- | --- |
| `MASTERMIND_PORT` | `47290` | The port, on `127.0.0.1`. `0` takes a free one. The hub prints `listening <port>` once it is up. |
| `MASTERMIND_TOKEN` | none | The token every request but `/health` must send as `x-mastermind-token`. Without it the hub refuses them all, since an open hub would let any local program approve a permission. |
| `MASTERMIND_IDLE_MS` | `60000` | The hub quits after this long without an authorized request. |
| `MASTERMIND_WINDOW_MS` | `10000` | The window counts as open this long after its last beat. |

Only requests addressed to `127.0.0.1:<port>` or `localhost:<port>` are answered, against DNS rebinding. A body over 1 MB is refused with `413`. When the port is taken, a second hub exits quietly: one hub per computer.

| Request | Body | Answer |
| --- | --- | --- |
| `GET /health` | | `{ "name": "narsil-mastermind-hub", "ok": true }`, without a token. |
| `POST /sessions` | `{ sessionId, cwd, title, status }` | `204`. A session reports itself; a later report replaces it. `sessionId` is `local_` and up to 64 letters, digits or dashes; `status` is `error`, `waiting`, `working`, `done` or `idle`. |
| `GET /sessions` | | The sessions, errors first, then those waiting for you, then those working. A session silent for an hour is dropped. |
| `POST /sessions/<id>/events` | `{ kind, tool, label }` | `{ seq }`. An event for the work map; `400` for a malformed id, `404` for a session the hub does not know. |
| `GET /events?since=<seq>` | | The events after `seq`, oldest first (the newest 500 are kept). |
| `POST /sessions/<id>/prompts` | `{ text }` | `204`. Queues a dictated prompt for the session; `400` without text or for a malformed id, `404` for a session the hub does not know. |
| `GET /sessions/<id>/prompts` | | The queued prompts, oldest first, as `[{ text }]`; reading them empties the queue. |
| `POST /window` | | `204`. The window's beat. |
| `GET /window` | | `{ open }`: whether the window beat within `MASTERMIND_WINDOW_MS`. The mods wait for a voice reply only while it is open. |
| `POST /asks` | `{ sessionId, kind: "permission", tool, summary }` or `{ sessionId, kind: "question", questions }` | `201 { id }`. Opens an ask that waits for a reply. |
| `GET /asks` | | The asks still waiting. |
| `GET /asks/<id>?wait=<ms>` | | `{ status: "pending" }`, `{ status: "answered", reply }` or `{ status: "withdrawn" }`. With `wait`, it answers as soon as the ask settles, or after `wait` ms (at most 30 s). |
| `POST /asks/<id>/reply` | `{ decision: "allow" \| "deny", reason }` for a permission, `{ answers }` for a question | `204`; `409` once already answered. |
| `DELETE /asks/<id>` | | `204`. The mod withdraws an ask it no longer waits for; its waiting readers get `withdrawn`. |
| `POST /quit` | | `204`, then the hub stops. |

## Development

```
claude plugin validate .
claude plugin test .
node --test --test-timeout=8000 hub/server.test.mjs
```

To open the window, install Electron once and start it:

```
cd app
npm install
npm start
```

## License

[MIT](LICENSE).
