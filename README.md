# Narsil Mastermind

A voice assistant for Claude Code, for one person on Windows. From one window it orchestrates sessions across repositories (the rules of narsil-boss), facilitates projects (the actions of narsil-idea), and approves permissions and answers Claude's questions by voice. All the work still happens in Claude Code, on the Claude subscription.

It is at its first step: the skeleton. The project record, with the brief, ideas and plan, is in `docs/project/PROJECT.md`.

## Layout

| Part | Where | What it does |
| --- | --- | --- |
| The mod | `.claude-plugin/`, `hooks/` | Runs inside each Claude Code session. Today it registers `/mastermind`. |
| The hub | `hub/server.mjs` | One local server per computer, on `127.0.0.1` only, that the mods report to and the window reads from. Today it answers `GET /health`. |
| The window | `app/` | The Electron app. Today it opens an empty page. |

## Development

```
claude plugin validate .
claude plugin test .
node --test hub/server.test.mjs
```

To open the window, install Electron once and start it:

```
cd app
npm install
npm start
```

## License

[MIT](LICENSE).
