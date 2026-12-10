# Auto Profile

`auto-profile` is a Paseo plugin that applies a default or last manually selected agent profile to new chats. Its composer toolbar selector shows the active profile and lets you choose a profile or No profile before sending. Existing chats show the saved profile in a read-only control. On compact layouts, a pill above the composer shows the active profile and opens a read-only summary. The UI follows Paseo's language setting, with English as the default and Simplified Chinese available.

## Screenshots

![Composer toolbar selector](assets/composer-en.png)

![Plugin settings](assets/settings-en.png)

## Installation

Requires Paseo 0.20.3 or later and plugins enabled on the host. Install from Git:

```bash
paseo plugin add git:YatsukiRenka/auto-profile
```

Configure agent profiles on the same host, then open Settings > Plugins > Auto Profile.

## Settings

- **Apply a default profile to new chats** is enabled by default. Manual selections in the toolbar remain available when it is off.
- **Default profile** selects a specific host profile or **Last manually selected profile**, the default. An absent or deleted profile leaves new chats without a default profile.
- The remembered profile is updated by explicit selections through the plugin toolbar or Paseo's built-in picker.

Only interactive UI drafts receive default injection. Subagents created through `create_agent`, CLI runs and scheduled agents are unaffected.

On compact layouts, draft composer controls mount only after opening the model menu, which applies the default profile. Sending directly without opening the menu leaves the draft unmarked and skips default injection, preserving strict subagent isolation.

Host settings persist `enabled` and `defaultProfileId`. Runtime state stores only the last selected profile ID in `<PASEO_HOME>/plugin-data/auto-profile/state.json`, using `~/.paseo` when `PASEO_HOME` is unset. The plugin does not contact external services. Profile system prompts are sent to the selected agent provider during normal agent creation.

## Known limitations

Paseo's plugin composer API does not expose the draft `systemPrompt` or built-in picker profile selection before sending. Changing to a different model, mode or thinking option in the built-in picker disables automatic injection and shows No profile. A profile chosen through that picker appears in the control after the first message is sent. The server matches the selection without overwriting its `systemPrompt`. The plugin's toolbar selector updates the display immediately before sending.

Profile prompts apply at agent creation and do not change a running agent's prompt.

## Local development

From the project directory:

```bash
npm install
npm run typecheck
npm test
paseo plugin reload auto-profile
```

For an initial local installation, use `paseo plugin install <absolute-project-path>`. Tests store temporary data in `.temp/`.

## License

MIT. See [LICENSE](LICENSE).
