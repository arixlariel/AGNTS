# AGNTS: a live local dashboard for your AI coding agents

See what every **Claude Code**, **Codex** and **Google Antigravity** agent is doing, which one is waiting for you and where your tokens go. Two visual front ends over one local backend. Nothing leaves your machine, and reading your agents costs no tokens.

![Canvas: every project is a watercolor stain, every conversation lives inside it](docs/media/canvas.gif)

![Agent Origami: every project is a block of a miniature paper city](docs/media/origami.gif)

*All pictures on this page use the built-in sample data.*

| Front end | What it is | Address |
|---|---|---|
| [Canvas](#front-end-1-canvas) | A watercolor map: each project is a stain, each conversation is something alive inside it | http://127.0.0.1:4747 |
| [Agent Origami](#front-end-2-agent-origami) | A paper and concrete miniature city: each project is a block, each agent has a desk | http://127.0.0.1:4798 |

## Quick start

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22.13 or newer.

```bash
git clone https://github.com/arixlariel/AGNTS.git
```

```bash
cd AGNTS
```

```bash
npm install
```

```bash
npm run doctor
```

```bash
npm start
```

Open http://127.0.0.1:4747 (Canvas) or http://127.0.0.1:4798 (Origami). The app finds the conversations of each tool by itself. If there are none, it shows sample data.

- `npm run canvas` or `npm run origami` starts only one.
- `npm run demo` shows sample data and opens the browser.
- `PORT=4800 node backend/server.mjs canvas` uses another port.

## Or just tell your agent to do it

Clone the repository, open Claude Code, Codex or Antigravity inside it and paste:

````text
Set up AGNTS on this machine. It is in the current folder. Read README.md and follow it, asking me before installing anything that needs administrator rights:

1. Run `node --version`. If it is older than 22.13, tell me how to update on my system and wait until I do.
2. Run `npm run doctor` and explain every MISSING or WARN line in plain words.
3. Run `npm install` and `npm start` (or `node backend/server.mjs --demo` if I have no conversations yet) and give me the addresses.
4. Ask me to open them and confirm both views show.
5. Ask me whether it should start automatically at login, and if so run `npm run on`.
6. Tell me what works and what does not, without assuming anything you did not check.

Do not change repository files or my settings unless I ask.
````

## Always running

```bash
npm run on
```

This starts the server when you log in and starts it again if it stops. Turn it off with:

```bash
npm run off
```

| System | What `npm run on` sets up | Tested |
|---|---|---|
| macOS | A LaunchAgent (`~/Library/LaunchAgents/com.agnts.server.plist`) | On a real Mac |
| Linux | A systemd user service (`agnts.service`) | File generation only |
| Windows | An entry in your user's `Run` registry key that supervises the server | Not on a real machine yet |

To start only one front end: `npm run on -- canvas`. Run `npm run on` again after moving the folder or updating Node.

## Run it as your wallpaper

AGNTS ships no wallpaper app of its own. The page works in any tool that shows a website as the desktop background. Run `npm run on` first so the address is always there, then point one of these at `http://127.0.0.1:4747` or `http://127.0.0.1:4798`:

| System | Tool | Notes |
|---|---|---|
| macOS | [Plash](https://sindresorhus.com/plash) | Add the address as a website. The App Store version needs macOS 26; older versions are on its site |
| Windows | [Lively Wallpaper](https://github.com/rocksdanister/lively) | Add the address as a new wallpaper |
| Linux | A web wallpaper plugin for your desktop, for example on the [KDE Store](https://store.kde.org) | Depends on the desktop |

These are third party apps and were not tested with AGNTS. This is the Canvas full screen, which is what the wallpaper shows:

![Canvas full screen](docs/media/canvas.jpg)

## Colors

Both front ends use the same colors. A color depends only on the state, never on the tool, and stays until its cause is solved. If several apply, the one higher in the list wins.

| Color | Meaning |
|---|---|
| Red | Waiting for your approval or your answer |
| Pink | Usage limit or credits exhausted |
| Dark gray | Stopped by an error, repeating itself, or sharing a folder with another agent |
| Blue | Heavy context, only in Codex and Antigravity (125,000 tokens by default). Claude Code compacts on its own, so it never gets this color |
| White | Running tests, or a security or SEO review |
| Yellow | Committing, pushing, building or deploying |
| Light blue | Working |
| Green | Done |

Only red, pink and gray need you, and only they notify.

## Front end 1: Canvas

![The menu of Canvas with the alerts](docs/media/canvas-menu.jpg)

- **Projects.** One per folder, even when several tools work in it. A renamed or moved folder is followed on its own and keeps its place, style and claims.
- **Four styles.** Each new project takes Ink, Reef or Garden in turn and keeps it for life. A project that rests (all archived, or quiet for seven days) becomes a solar system until someone works there again.
- **Agents.** Conversations of the last 60 days and their subagents, plus the models loaded in Ollama and LM Studio and the model APIs you use.
- **Edge notices.** When a project that needs you is off screen, the item that needs you shows at the edge, with its own drawing and movement. Click it to go there.
- **Terrain.** The background is a topographic map that follows the shape and place of your projects.
- **Flow.** Where your tokens went in the last 5 hours or 7 days, by tool, project and conversation.
- **Agent panel.** State, branch, model, recent activity and a context bar, with lime marks where the warning starts and where it compacts. Open the folder in your editor from there.
- **Stable layout.** Positions are saved and are the same in every browser.

![The Flow sheet: tokens by tool, project and conversation](docs/media/canvas-flow.jpg)

![The panel of one agent](docs/media/canvas-agent.jpg)

| Key or gesture | Action |
|---|---|
| Drag, WASD or arrows | Move |
| Wheel (down zooms in), pinch, Enter and Backspace | Zoom |
| Click an agent | Frame its project and open its panel |
| Click a project name | Frame the project |
| `M` or `I` | Radial menu: limits, projects and agents. It opens on the selected agent |
| `F` | Flow |
| `/` or `Ctrl`/`⌘` + `K` | Search projects, agents and their last 24 hours |
| `Esc` | Close everything and see all projects |

## Front end 2: Agent Origami

![Agent Origami overview](docs/media/origami.jpg)

Each project is a block of paper and concrete with its own architecture, which it keeps for life along with its place. Each agent has a desk in the color of its state, and the figure on it says what happens: a crane works, a sealed envelope waits for you, crumpled paper stopped, a plane publishes, a beetle runs tests, a star carries a big context and a cube is done. Subagents are small cranes next to their desk.

![One agent in Agent Origami](docs/media/origami-agent.jpg)

The city goes about its day. Every car parks, and each trip has a driver who walks out of a door, drives to another space and walks in at the other end. Traffic keeps to its lane, stops at the lights and gives way at crossings; buses call at their stops and carry the people waiting there. Your agents move it too: trucks deliver to projects that are working, a repair van goes to one with an error, the post waits at one that needs your answer, and a resting project gets no visitors.

With the camera still and a browser with WebGPU, the scene is path traced and refines in a few seconds. While it moves, or without WebGPU, it uses lighting baked in Blender. Above 16 projects the small details are removed to stay smooth.

Drag, WASD or arrows move; the wheel, `+` and `-` zoom; `/` or `Ctrl`/`⌘` + `K` searches; `N` goes to the next one waiting for you; `F` shows everything and `Esc` closes. `?demo=1` shows sample data and `?gl=1` forces WebGL2.

## Inside your agent's app

`backend/mcp.mjs` draws the Canvas inside apps that support MCP views, without opening any port. Register it once with the full path, then ask "show me the canvas".

| App | Setup |
|---|---|
| Claude Code | `claude mcp add --scope user agent-canvas -- node /path/to/AGNTS/backend/mcp.mjs` (already set in this folder by `.mcp.json`) |
| Codex | `codex mcp add agent-canvas -- node /path/to/AGNTS/backend/mcp.mjs` and `enable_mcp_apps = true` under `[features]` in `~/.codex/config.toml` |
| Antigravity | `"agent-canvas": { "command": "node", "args": ["/path/to/AGNTS/backend/mcp.mjs"] }` in `~/.gemini/config/mcp_config.json` |

Terminals do not draw views: use the page there. Add `--with-office` to also offer the queries below as MCP tools.

## The backend

One Node.js server with no runtime dependencies (`three` is only used to draw Origami).

- **Incremental readers** for Claude Code, Codex and Antigravity logs: only new lines are read, and damaged or huge lines are skipped.
- **Project grouping** by folder identity (inode and birth time), so renames and moves are followed.
- **Status signals**: waiting, approval, usage limit, errors, loops, two agents in the same folder, tests, builds, deploys, security and SEO.
- **Context and compaction**: tokens in use, the model and its effort, when it will compact, and tokens used outside the cache over 5 hours and 7 days.
- **Git state** per project: branch, changes, ahead and behind.
- **Live updates** over server-sent events, only when something changes.
- **Local models and APIs**: Ollama, LM Studio, and the model APIs found in your environment or called by an agent.
- **Claims**, so one agent can reserve a file or folder and others know.
- **A CLI for agents** that answers "what is everyone doing?" without a model call:

```bash
node backend/cli.mjs status
```

`brief`, `handoff`, `claim`, `release`, `claims`, `unnamed` and `name` are listed by `node backend/cli.mjs help`. `unnamed` and `name` give a readable title to conversations that only have their first prompt; names are kept in `~/.agents/names.json`.

| | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Working or idle | Yes, from its list of open sessions | From the log | Yes, from its database |
| Asks for permission | Depends on the version | Not recorded | Yes |
| Context, model and effort | Yes | Yes | Yes |
| Tokens used, outside the cache | Yes | Yes | Yes |
| 5 hour and weekly limits | Only when exhausted | Percentage of the last use | Only when exhausted |
| When it will compact | From its settings | If set | Not available |

Three things are inferred, because no tool states them: *waiting for your answer* (the last message is a question), the *kind of task* (from the program it runs) and *overlap* (two conversations working in the same folder). The log formats of Codex and Antigravity are not public and may change with an update. If a tool stops showing up, run `npm run doctor`.

## Configuration

Nothing is required. Files live in `data/`, or in the folder set by `AGENT_CANVAS_DATA`, and are ignored by Git.

| File | Contents |
|---|---|
| `canvas.config.json` | `contextWarnTokens`: when Codex and Antigravity turn blue (125000). `editor`: what opens folders: `auto`, `antigravity`, `cursor`, `code` or `system` |
| `aliases.json` | Rarely needed. For folders moved before the app ever saw them, or to another disk: `{ "/old/path": "/new/path" }` |
| `canvas.layout.json`, `canvas.claims.json`, `.canvas-folders.json` | Layout, claims and known folders, written by the app |

Compaction is read, never changed. Claude Code: `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, `autoCompactWindow`, `modelSettings` and `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE`, or the default. Codex: `model_auto_compact_token_limit` in the project's or your `.codex/config.toml`.

### Where each system keeps the logs

| | Windows | macOS | Linux |
|---|---|---|---|
| Claude Code | `%USERPROFILE%\.claude` | `~/.claude` | `~/.claude` or `~/.config/claude` |
| Codex | `%USERPROFILE%\.codex` | `~/.codex` | `~/.codex` or `~/.config/codex` |
| Antigravity | `%USERPROFILE%\.gemini` | `~/.gemini` | `~/.gemini` |

`CLAUDE_CONFIG_DIR`, `CODEX_HOME` and `GEMINI_HOME` add other folders. `OLLAMA_HOST` and `LM_STUDIO_URL` set local model servers, on this machine only. Sessions inside WSL are not visible from Windows. Tests run on the three systems on every push; real sessions have only been used on macOS.

## Privacy and security

- The server listens only on `127.0.0.1` and rejects requests that come from other websites.
- **There is no password.** Any program or user on your own computer can read your conversations through the local address. Do not run it on a shared machine.
- For API keys, only whether the variable exists is checked, never its value.
- Your logs are read, never modified, and nothing is sent anywhere.
- "Open" only opens folders of projects on the canvas and never runs a file.

## Development

```bash
npm test
```

```bash
npm run test:e2e
```

```bash
npm run check
```

`npm test` runs the unit tests, `test:e2e` drives Origami in Chromium, and `check` looks for syntax errors, secrets, personal paths, emails and big files before a push.

| Folder | Contents |
|---|---|
| `backend/` | Readers, state, API, server, CLI and MCP view |
| `shared/` | States, colors, phrases and formats used by the backend and both front ends |
| `front/canvas/`, `front/origami/` | The two front ends |
| `tools/` | Autostart, checks and the Blender baking scripts |

If you change an Origami model or the light, bake again with `tools/origami/bake.sh` (needs Blender 5). The concrete and oak textures are CC0 scans (see `tools/origami/source`). The project rules and code map are in [AGENTS.md](AGENTS.md).

## License

[Mozilla Public License 2.0](LICENSE). © Ariel Bustillo León.
