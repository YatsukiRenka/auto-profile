import type { PluginServerContext } from "@getpaseo/plugin/server";
import { join } from "node:path";
import { homedir } from "node:os";
import { METADATA_DRAFT_KEY } from "./shared/constants";
import { parseAgentProfiles } from "./shared/profiles";
import { getStateRpc, setLastSelectedRpc, watchStateSubscription } from "./shared/rpc";
import { defaultsSettings } from "./shared/settings";
import { handleAgentCreateBefore } from "./server/create-hook";
import { AutoProfileStateStore } from "./server/state-store";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(defaultsSettings);
  const state = new AutoProfileStateStore(process.env.PASEO_HOME ?? join(homedir(), ".paseo"));
  server.handle(getStateRpc, () => state.get());
  server.handle(setLastSelectedRpc, ({ profileId }) => state.setLastSelectedProfileId(profileId));
  server.handle(watchStateSubscription, (_input, { push, signal }) => {
    if (signal.aborted) return;
    const stop = state.subscribe(push);
    signal.addEventListener("abort", stop, { once: true });
  });
  const removeHook = server.addHook("agent.create.before", async ({ request }, { paseo }) => {
    if (request.metadata?.[METADATA_DRAFT_KEY] !== true) return;
    const [settingsState, runtimeState, config] = await Promise.all([
      settings.read(), state.get(), paseo.config.get(),
    ]);
    if (settingsState.status !== "ready") throw new Error(settingsState.error);
    return handleAgentCreateBefore(request, {
      profiles: parseAgentProfiles(config.config.agentProfiles),
      settings: settingsState.values,
      lastSelectedProfileId: runtimeState.lastSelectedProfileId,
      setLastSelectedProfileId: (profileId) => state.setLastSelectedProfileId(profileId),
    });
  });
  return async () => {
    removeHook();
    await state.close();
  };
}
