Auto Profile automatically applies a chosen default or the last manually selected agent profile to new chats. Its composer toolbar selector shows the active profile and lets you switch profiles or choose No profile before sending a message. Running chats show the saved profile in a read-only control. On phones and narrow windows, a pill above the composer shows the active profile and opens a read-only summary. The interface supports English and Simplified Chinese using Paseo's language setting.

The toolbar control marks interactive UI drafts and applies the profile's provider, model, mode, thinking option and provider options. On creation, the server's `agent.create.before` hook injects the profile's `systemPrompt`, or matches an existing prompt to a profile without overwriting it. Subagents created through `create_agent`, CLI runs and scheduled agents are unaffected.

On phones and narrow windows, draft composer controls mount only when the model menu is opened. Opening it applies the default profile. Sending directly without opening that menu leaves the draft unmarked and skips default injection. This keeps subagents strictly isolated from UI defaults.

## Setup and requirements

Requires Paseo 0.20.3 or later, with plugins enabled on the host. Configure existing agent profiles on that host, then open Settings > Plugins > Auto Profile. No additional account or token is required.

## Settings and data access

- Apply a default profile to new chats: enabled by default. Turning it off stops automatic selection; you can still choose a profile from the toolbar.
- Default profile: choose an existing host profile or Last manually selected profile. The latter is the default. With no remembered profile, or if the chosen profile was deleted, no default profile is applied.
- Last manually selected profile: shows the profile remembered from an explicit selection in the plugin toolbar or Paseo's built-in picker.

Host plugin settings store `enabled` and `defaultProfileId` through Paseo's settings API. Runtime state stores only the last selected profile ID locally in `<PASEO_HOME>/plugin-data/auto-profile/state.json`; if `PASEO_HOME` is unset, the root is `~/.paseo`. The plugin reads host profile definitions and settings, changes draft and creation metadata, and writes that local state file. Paseo plugins run as trusted code with access to the host.

The plugin itself sends no data to external services. A configured `systemPrompt` is sent to the selected agent provider as part of normal agent creation.

## Limitations

Paseo's plugin composer API does not currently expose a draft's `systemPrompt` or built-in picker profile selection before a message is sent. Switching to a model, mode or thinking option that differs from the active profile in Paseo's built-in picker disables automatic injection and shows No profile. Choosing a profile through that picker updates the displayed profile name after the first message is sent. Server-side matching never overwrites the chosen profile's `systemPrompt`. Choosing a profile through the plugin's toolbar selector updates the display immediately, before sending.

Profile prompts apply when an agent is created. Selecting a different profile does not rewrite the prompt of a running agent.
