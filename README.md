<div align="center">

# Auto Profile

Automatically apply a default or last-selected agent profile to new chats and show the active profile in the composer.

**English** | [简体中文](README.zh-CN.md)

[![Version: v0.1.0](https://img.shields.io/badge/version-v0.1.0-2563eb?style=flat-square)](https://github.com/YatsukiRenka/auto-profile/tags)
[![Paseo: >=0.20.3](https://img.shields.io/badge/Paseo-%3E%3D0.20.3-2563eb?style=flat-square)](https://paseo.sh/)
[![License: MITNC-1.0](https://img.shields.io/badge/license-MITNC--1.0-64748b?style=flat-square)](LICENSE)

</div>

> [!NOTE]
> Looking for an all-in-one suite? [Paseo Plus](https://github.com/YatsukiRenka/paseo-plus) includes all Auto Profile features alongside a multi-host session tree, team dashboard, session usage analytics, in-project Git worktree placement, and model fingerprint detection. It reads existing remembered selections from `plugin-data/auto-profile/state.json` automatically; disable or remove `auto-profile` before enabling `paseo-plus` to avoid duplicate composer controls and creation hooks.

## Screenshots

**Composer toolbar selector**

![Composer toolbar selector](assets/composer-en.png)

**Plugin settings**

![Plugin settings](assets/settings-en.png)

## Features

- Apply a default profile or the last manually selected profile to new chats, including its system prompt at creation.
- See the active profile in the composer toolbar and switch to any host profile or **No profile** before sending.
- On mobile and compact layouts, view a read-only active profile pill above running chats; press it for the source and configuration summary.
- Keep subagents created through `create_agent`, CLI runs and scheduled agents isolated from UI profile defaults.
- Follow Paseo's language setting with English and Simplified Chinese UI.
- Use host-provided libraries, with zero runtime dependencies and no external build step.

## Overview

| Specification | Value |
| --- | --- |
| Version | `0.1.0` |
| Paseo requirement | `>=0.20.3` |
| Supported clients | Desktop, Web, iOS, Android |
| Runtime dependencies | None (host-provided libraries only) |
| Build step | None (compiled directly by Paseo) |
| License | [MITNC-1.0](LICENSE) |

## Installation

Requires Paseo `>=0.20.3`, plugins enabled on the host under **Settings → Plugins**, and at least one **Agent Profile** configured on that host.

Install from Git:

```bash
paseo plugin add git:YatsukiRenka/auto-profile
```

Update an installed copy:

```bash
paseo plugin update auto-profile
```

## Configuration

Open **Settings → Plugins → Auto Profile**. Profiles come from the selected host's existing Agent Profiles.

| Setting | Default | Behavior |
| --- | --- | --- |
| Apply a default profile to new chats | On | Automatically selects a profile for new UI chats. Manual toolbar selection remains available when off. |
| Default profile | Last manually selected profile | The first option is **Last manually selected profile**, followed by the host's profiles. Choose one to use for new chats. |
| Last manually selected profile | None yet | Read-only display of the remembered explicit selection from the plugin toolbar or a built-in picker selection recognized at creation. |

With no remembered profile or a deleted target profile, no default is applied. Choosing **No profile** in the composer skips profile prompt injection for that draft.

## How it works & privacy

1. The composer control marks interactive UI drafts with `auto-profile.draft` and applies the selected profile's provider, model, mode, thinking option and provider options.
2. The server's `agent.create.before` hook handles only marked drafts, applies the profile's `systemPrompt` and records the profile ID, name and selection source in metadata. An existing non-empty prompt is preserved; a uniquely matching profile is recorded without replacing it.
3. Subagents created through `create_agent`, CLI runs and scheduled agents lack this UI draft marker, so the hook leaves them unchanged.

Host plugin settings store `enabled` and `defaultProfileId` through Paseo. Runtime state stores only the last selected profile ID in `<PASEO_HOME>/plugin-data/auto-profile/state.json`. When `PASEO_HOME` is unset, the root is `~/.paseo`.

The plugin reads host profile definitions and settings and makes no outbound network calls to external services. Profile system prompts reach the selected agent provider through Paseo's normal agent creation flow.

## Known limitations

- **Built-in picker visibility:** Paseo's composer API does not expose a draft's `systemPrompt` or built-in profile selection before sending. Choosing a different provider, model, mode or thinking option that no longer matches the profile shows **No profile** and disables automatic injection. A profile chosen through the built-in picker appears after the first message; the plugin toolbar reflects its own selections immediately.
- **Mobile and compact drafts:** Composer controls mount only when the model menu is opened. Open it before the first message to initialize the configured default. Sending directly without opening the menu leaves the draft unmarked and skips default injection, preserving subagent isolation.
- **Creation-time prompts:** Profile `systemPrompt` applies when an agent is created. Selecting another profile does not rewrite a running agent's prompt; running chats expose read-only profile information.

## Development

From the project directory:

```bash
npm install
npm run typecheck
npm test
```

Install the local folder once, then reload it after edits:

```bash
paseo plugin install <absolute-path>
paseo plugin reload auto-profile
```

Paseo compiles the plugin directly and provides its runtime libraries. Development dependencies support local checks and tests. Tests store temporary data in `.temp/`.

```text
client/   Composer controls, profile pill, settings and translations
server/   Agent creation hook and local state storage
shared/   Profile helpers, settings and RPC contracts
test/     Regression and behavior tests
assets/   Documentation screenshots
```

## License

MIT + NO CLAUDE (MITNC-1.0) © 2026 YatsukiRenka. See [LICENSE](LICENSE).
