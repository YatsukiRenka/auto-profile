import { useSyncExternalStore, type ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginComposer } from "@getpaseo/plugin/client";
import { Select } from "@getpaseo/plugin/client/ui";
import { ComposerProfileControl } from "../client/composer-profile-control";
import { METADATA_DRAFT_KEY, METADATA_PROFILE_ID_KEY, METADATA_PROFILE_NAME_KEY, METADATA_SOURCE_KEY, NONE_PROFILE_ID } from "../shared/constants";
import type { AgentProfile } from "../shared/profiles";
import { createLocale } from "./locale";

const hooks = vi.hoisted(() => ({
  composer: vi.fn(), settings: vi.fn(), profiles: vi.fn(), state: vi.fn(),
  remember: vi.fn(), toast: { error: vi.fn() },
}));
vi.mock("@getpaseo/plugin/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@getpaseo/plugin/client")>(),
  useComposer: hooks.composer, useSettings: hooks.settings, useRpc: () => hooks.remember,
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({ Select: vi.fn(() => null), useToast: () => hooks.toast }));
vi.mock("../client/use-host-profiles", () => ({ useHostProfiles: hooks.profiles }));
vi.mock("../client/use-plugin-state", () => ({ usePluginState: hooks.state }));

const lead: AgentProfile = {
  id: "lead", name: "Lead", provider: "codex", model: "gpt-5", modeId: "plan",
  thinkingOptionId: "high", options: { fast: true },
};
const reviewer: AgentProfile = { ...lead, id: "reviewer", name: "Reviewer", model: "review-model" };
const locked = new Error("The composer is locked while the agent is being created.");
type Agent = PluginComposer["agent"];
const matchingAgent: Agent = {
  provider: lead.provider, model: lead.model!, mode: lead.modeId!, thinking: lead.thinkingOptionId!,
  options: { fast: true }, metadata: {
    [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: lead.id,
    [METADATA_PROFILE_NAME_KEY]: lead.name, [METADATA_SOURCE_KEY]: "default",
  },
};

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

function createHost(initial: Partial<Agent> = {}, context: PluginComposer["context"] = "draft") {
  let agent: Agent = { provider: "claude", model: "old-model", mode: null, thinking: null, options: {}, metadata: {}, ...initial };
  const listeners = new Set<() => void>();
  let autoRender = true;
  let snapshot: PluginComposer;
  function show(next = agent) {
    snapshot = { ...commands, context, prompt: "", attachments: [], agent: next };
    for (const listener of listeners) listener();
  }
  function change(patch: Partial<Agent>) {
    agent = { ...agent, ...patch };
    if (autoRender) show();
  }
  const commands = {
    setPrompt: vi.fn(), insertText: vi.fn(), focus: vi.fn(async () => {}),
    addAttachment: vi.fn(), removeAttachment: vi.fn(),
    setProvider: vi.fn(async (provider: string) => { change({ provider, model: null, mode: null, thinking: null, options: {} }); }),
    setModel: vi.fn(async (model: string) => { change({ model }); }),
    setMode: vi.fn(async (mode: string) => { change({ mode }); }),
    setThinking: vi.fn(async (thinking: string) => { change({ thinking }); }),
    setOptions: vi.fn(async (options: Parameters<PluginComposer["setOptions"]>[0]) => { change({ options: { ...agent.options, ...options } }); }),
    setMetadata: vi.fn(async (patch: Parameters<PluginComposer["setMetadata"]>[0]) => {
      const metadata = { ...agent.metadata, ...patch };
      for (const key of Object.keys(metadata)) if (metadata[key] === null) delete metadata[key];
      change({ metadata });
    }),
  };
  show();
  const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
  hooks.composer.mockImplementation(() => {
    const value = useSyncExternalStore(subscribe, () => snapshot);
    return { ...value, setMetadata: (patch: Parameters<PluginComposer["setMetadata"]>[0]) => value.setMetadata(patch) };
  });
  return {
    ...commands, change, show, get agent() { return agent; },
    holdRenders() { autoRender = false; },
  };
}

let renderer: ReactTestRenderer | undefined;
let consoleError: ReturnType<typeof vi.spyOn>;
let locale: ReturnType<typeof createLocale>;
const controls = (count: number) => Array.from({ length: count }, (_, key) => <ComposerProfileControl key={key} />);
async function mount(count = 1) {
  await act(async () => { renderer = create(locale.wrap(controls(count))); });
}
async function rerender(count = 1) {
  await act(async () => { renderer!.update(locale.wrap(controls(count))); });
}
function select(index = 0): ComponentProps<typeof Select> {
  return renderer!.root.findAllByType(Select)[index].props as ComponentProps<typeof Select>;
}
async function choose(value: string) {
  await act(async () => { await select().onValueChange({ value }); });
}
async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}
beforeAll(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => {
  vi.clearAllMocks();
  locale = createLocale();
  hooks.settings.mockReturnValue({ status: "ready", values: { enabled: true, defaultProfileId: lead.id } });
  hooks.profiles.mockReturnValue({ data: [lead, reviewer], error: null });
  hooks.state.mockReturnValue({ data: { lastSelectedProfileId: null }, error: null });
  hooks.remember.mockResolvedValue({ lastSelectedProfileId: lead.id });
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  if (renderer) await act(async () => { renderer!.unmount(); });
  vi.useRealTimers();
  renderer = undefined;
  locale.runtime.dispose();
  for (const [message] of consoleError.mock.calls) {
    expect(String(message)).toMatch(/^react-test-renderer is deprecated/);
  }
  vi.restoreAllMocks();
});

describe("ComposerProfileControl", () => {
  it("applies the configured fixed default without waiting for last-selection state", async () => {
    hooks.settings.mockReturnValue({ status: "ready", values: { enabled: true, defaultProfileId: reviewer.id } });
    hooks.state.mockReturnValue({ data: undefined, error: new Error("last selection unavailable") });
    const host = createHost({}, "new-workspace");
    await mount(2);
    expect(select().value).toBe(reviewer.id);
    expect(host.agent).toMatchObject({
      provider: reviewer.provider, model: reviewer.model, mode: reviewer.modeId,
      thinking: reviewer.thinkingOptionId, options: reviewer.options,
      metadata: {
        [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: reviewer.id,
        [METADATA_PROFILE_NAME_KEY]: reviewer.name, [METADATA_SOURCE_KEY]: "default",
      },
    });
    expect(hooks.remember).not.toHaveBeenCalled();
  });

  it("still waits for the last selection when it is the configured default", async () => {
    hooks.settings.mockReturnValue({ status: "ready", values: { enabled: true, defaultProfileId: "__last__" } });
    hooks.state.mockReturnValue({ data: undefined, error: null });
    const host = createHost({}, "new-workspace");
    await mount();
    expect(host.agent.metadata).toEqual({ [METADATA_DRAFT_KEY]: true });
    hooks.state.mockReturnValue({ data: { lastSelectedProfileId: reviewer.id }, error: null });
    await rerender();
    expect(select().value).toBe(reviewer.id);
    expect(host.agent.model).toBe(reviewer.model);
  });

  it.each([null, "", "  "])("only stamps a new workspace until the host resolves provider %j", async (provider) => {
    vi.useFakeTimers();
    const host = createHost({ provider, model: null }, "new-workspace");
    const setProvider = host.setProvider.getMockImplementation()!;
    host.setProvider.mockImplementation(async (value) => {
      if (!host.agent.provider?.trim()) throw new Error("Unknown or unavailable provider: " + value);
      await setProvider(value);
    });
    await mount(2);
    await rerender(2);
    expect(host.agent.metadata).toEqual({ [METADATA_DRAFT_KEY]: true });
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    expect(host.setProvider).not.toHaveBeenCalled();
    expect(hooks.toast.error).not.toHaveBeenCalled();
    await act(async () => { host.change({ provider: "claude", model: "old-model" }); });
    expect(host.agent).toMatchObject(matchingAgent);
    expect(select().value).toBe(lead.id);
  });

  it("waits for the host provider on re-entry with a saved default, without reselecting it", async () => {
    vi.useFakeTimers();
    const host = createHost({ ...matchingAgent, provider: null, model: null, thinking: null }, "new-workspace");
    host.setProvider.mockRejectedValue(new Error("Unknown or unavailable provider: codex"));
    await mount();
    await act(async () => { host.change({ provider: "" }); });
    expect(host.setProvider).not.toHaveBeenCalled();
    expect(select().value).toBe(lead.id);
    await act(async () => { host.change(matchingAgent); });
    expect(host.setMetadata).not.toHaveBeenCalled();
    expect(hooks.toast.error).not.toHaveBeenCalled();
    expect(select().value).toBe(lead.id);
  });

  it("tries the fixed profile if the host has no preferred provider", async () => {
    vi.useFakeTimers();
    const host = createHost({ provider: null, model: null }, "new-workspace");
    await mount(2);
    expect(host.agent.metadata).toEqual({ [METADATA_DRAFT_KEY]: true });
    await advance(100);
    expect(host.agent).toMatchObject(matchingAgent);
    expect(host.setProvider).toHaveBeenCalledTimes(1);
  });

  it("lets a manual choice supersede the initial wait for an empty provider", async () => {
    vi.useFakeTimers();
    const host = createHost({ provider: null }, "new-workspace");
    await mount();
    await choose(reviewer.id);
    await advance(2000);
    expect(host.agent.model).toBe(reviewer.model);
    expect(host.agent.metadata[METADATA_SOURCE_KEY]).toBe("manual");
    expect(host.setProvider).toHaveBeenCalledTimes(1);
  });

  it("retries a temporarily unavailable target provider without marking the draft as opted out", async () => {
    vi.useFakeTimers();
    const host = createHost({}, "new-workspace");
    host.setProvider.mockRejectedValueOnce(new Error("Unknown or unavailable provider: codex"));
    await mount(2);
    expect(host.agent.metadata).toEqual({ [METADATA_DRAFT_KEY]: true });
    expect(select().disabled).toBe(false);
    await advance(1000);
    expect(host.agent).toMatchObject(matchingAgent);
    expect(host.setProvider).toHaveBeenCalledTimes(2);
    expect(hooks.toast.error).not.toHaveBeenCalled();
  });

  it("reports a genuinely unavailable provider after bounded retries", async () => {
    vi.useFakeTimers();
    const host = createHost({}, "new-workspace");
    const failure = new Error("Unknown or unavailable provider: codex");
    host.setProvider.mockRejectedValue(failure);
    await mount();
    expect(hooks.toast.error).not.toHaveBeenCalled();
    await advance(250);
    await advance(1000);
    await advance(60000);
    expect(host.setProvider).toHaveBeenCalledTimes(3);
    expect(hooks.toast.error).toHaveBeenCalledTimes(1);
    expect(hooks.toast.error).toHaveBeenCalledWith(failure.message);
    expect(select().title).toBe("Profile: " + failure.message);
  });

  it("does not retry a provider error for a different target", async () => {
    const host = createHost({}, "new-workspace");
    const failure = new Error("Unknown or unavailable provider: another");
    host.setProvider.mockRejectedValue(failure);
    await mount();
    expect(hooks.toast.error).toHaveBeenCalledWith(failure.message);
    expect(host.setProvider).toHaveBeenCalledTimes(1);
  });

  it("keeps a shared new-workspace draft selected across cold and stale form renders on re-entry", async () => {
    vi.useFakeTimers();
    const host = createHost({}, "new-workspace");
    await mount();
    expect(select().value).toBe(lead.id);
    await rerender(0);
    const saved = host.agent.metadata;
    host.change({ provider: null, model: null, mode: null, thinking: null, options: {} });
    host.holdRenders();
    await rerender(2);
    expect(select().value).toBe(lead.id);
    for (const patch of [{ model: "old", thinking: "low" }, { thinking: null }, {}]) {
      await act(async () => { host.show({ ...matchingAgent, ...patch, metadata: { ...saved } }); });
      expect(select().value).toBe(lead.id);
    }
    expect(host.setMetadata).not.toHaveBeenCalledWith(expect.objectContaining({ [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID }));
    expect(hooks.toast.error).not.toHaveBeenCalled();
  });

  it("restores a saved default's actual settings once, then respects manual changes", async () => {
    const host = createHost({ ...matchingAgent, model: "old", mode: null, options: {} }, "new-workspace");
    // The host recomputes thinking on model changes even when the old model matched the requested effort.
    host.setModel.mockImplementation(async (model) => { host.change({ model, thinking: "low" }); });
    await mount(2);
    await rerender(2);
    expect(host.agent).toMatchObject(matchingAgent);
    expect(host.setModel).toHaveBeenCalledTimes(1);
    expect(host.setThinking).toHaveBeenCalledTimes(1);
    expect(hooks.remember).not.toHaveBeenCalled();
    await act(async () => { host.change({ model: "chosen-model" }); });
    expect(select().value).toBe(NONE_PROFILE_ID);
    await rerender(0);
    await rerender();
    expect(host.agent.model).toBe("chosen-model");
    expect(select().value).toBe(NONE_PROFILE_ID);
    expect(host.setModel).toHaveBeenCalledTimes(1);
  });

  it.each([reviewer.id, NONE_PROFILE_ID])("preserves an explicit %s on re-entry", async (value) => {
    const host = createHost({}, "new-workspace");
    await mount();
    await choose(value);
    await rerender(0);
    const saved = host.agent;
    host.change({ ...saved, metadata: { ...saved.metadata } });
    await rerender();
    expect(host.agent).toEqual(saved);
    expect(select().value).toBe(value);
    expect(host.setProvider).toHaveBeenCalledTimes(1);
  });

  it.each([
    { enabled: false, defaultProfileId: lead.id },
    { enabled: true, defaultProfileId: reviewer.id },
  ])("invalidates a mismatched former default only after settings resolve: %s", async (values) => {
    hooks.settings.mockReturnValue({ status: "loading" });
    const host = createHost({ ...matchingAgent, model: "chosen-model", metadata: { ...matchingAgent.metadata } }, "new-workspace");
    await mount(2);
    expect(select().value).toBe(lead.id);
    expect(host.setMetadata).not.toHaveBeenCalled();
    hooks.settings.mockReturnValue({ status: "ready", values });
    await rerender(2);
    expect(select().value).toBe(NONE_PROFILE_ID);
    expect(host.agent.metadata[METADATA_SOURCE_KEY]).toBe("none");
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    expect(host.setModel).not.toHaveBeenCalled();
  });

  it.each(["draft", "new-workspace"] as const)("keeps a model edited while the control was unmounted on the same %s form", async (context) => {
    const host = createHost({ ...matchingAgent, metadata: { ...matchingAgent.metadata } }, context);
    await mount();
    await rerender(0);
    host.change({ model: "chosen-model" });
    await rerender();
    expect(select().value).toBe(NONE_PROFILE_ID);
    expect(host.agent.model).toBe("chosen-model");
    expect(host.setModel).not.toHaveBeenCalled();
  });

  it("restores a default when re-entry gives the control a cloned snapshot and an old model", async () => {
    const host = createHost({ ...matchingAgent, metadata: { ...matchingAgent.metadata } }, "new-workspace");
    await mount();
    await rerender(0);
    host.change({ model: "old-model", metadata: { ...host.agent.metadata }, options: { ...host.agent.options } });
    await rerender(2);
    expect(host.agent).toMatchObject(matchingAgent);
    expect(host.setModel).toHaveBeenCalledTimes(1);
    expect(host.setMetadata).not.toHaveBeenCalled();
  });

  it("restores a saved manual profile over the host's default without remembering it again", async () => {
    const host = createHost({}, "new-workspace");
    await mount();
    await choose(reviewer.id);
    const saved = host.agent.metadata;
    await rerender(0);
    host.change({ ...matchingAgent, metadata: saved });
    await rerender(2);
    expect(select().value).toBe(reviewer.id);
    expect(host.agent.model).toBe(reviewer.model);
    expect(host.agent.metadata[METADATA_SOURCE_KEY]).toBe("manual");
    expect(hooks.remember).toHaveBeenCalledTimes(1);
    await act(async () => { host.change({ thinking: "low" }); });
    expect(select().value).toBe(NONE_PROFILE_ID);
    expect(host.agent.thinking).toBe("low");
  });

  it("retries an unlocked snapshot published before the previous stamp rejects", async () => {
    vi.useFakeTimers();
    const host = createHost({}, "new-workspace");
    const stamp = deferred();
    host.setMetadata.mockImplementationOnce(() => stamp.promise);
    await mount(2);
    await act(async () => { host.change({ metadata: {} }); });
    await act(async () => { stamp.reject(locked); });
    await advance(99);
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(host.agent).toMatchObject(matchingAgent);
    expect(host.setMetadata).toHaveBeenCalledTimes(3);
    expect(select(1).disabled).toBe(false);
    expect(hooks.toast.error).not.toHaveBeenCalled();
  });

  it("does not retry when a later setter rejects on the current snapshot", async () => {
    vi.useFakeTimers();
    const host = createHost({}, "new-workspace");
    const switched = deferred();
    host.setProvider.mockImplementationOnce(async (provider) => {
      host.change({ provider });
      await switched.promise;
    });
    host.setModel.mockRejectedValueOnce(locked);
    await mount(2);
    await act(async () => { switched.resolve(); });
    await advance(1000);
    expect(host.setModel).toHaveBeenCalledTimes(1);
    expect(host.agent.metadata).toEqual({ [METADATA_DRAFT_KEY]: true });
    expect(hooks.toast.error).not.toHaveBeenCalled();
  });

  it("coalesces locked snapshots, retries on an unlock snapshot, and never polls", async () => {
    vi.useFakeTimers();
    const host = createHost({}, "new-workspace");
    host.setMetadata.mockRejectedValueOnce(locked).mockRejectedValueOnce(locked);
    await mount(2);
    await advance(1000);
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i++) {
      await act(async () => { host.change({ metadata: {} }); });
      await advance(30);
    }
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    await advance(100);
    expect(host.setMetadata).toHaveBeenCalledTimes(2);
    await advance(60000);
    expect(host.setMetadata).toHaveBeenCalledTimes(2);
    await act(async () => { host.change({ metadata: {} }); });
    await advance(100);
    expect(host.setMetadata).toHaveBeenCalledTimes(4);
    expect(host.agent).toMatchObject(matchingAgent);
    expect(hooks.toast.error).not.toHaveBeenCalled();
  });

  it("cancels a pending unlock retry on unmount", async () => {
    vi.useFakeTimers();
    const host = createHost({}, "new-workspace");
    host.setMetadata.mockRejectedValueOnce(locked);
    await mount();
    await act(async () => { host.change({ metadata: {} }); });
    await rerender(0);
    await advance(1000);
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    expect(hooks.toast.error).not.toHaveBeenCalled();
  });

  it("does not repeatedly stamp a locked sent draft or carry the lock across re-entry", async () => {
    vi.useFakeTimers();
    const host = createHost({}, "new-workspace");
    await mount(2);
    const write = host.setMetadata.getMockImplementation()!;
    host.setMetadata.mockClear().mockRejectedValue(locked);
    await act(async () => { host.change({ metadata: {} }); });
    await rerender(2);
    await act(async () => { host.change({ metadata: {} }); });
    await rerender(2);
    expect(host.setMetadata.mock.calls.length).toBeLessThanOrEqual(1);
    expect(hooks.toast.error).not.toHaveBeenCalled();
    expect(select().title).toBe("Profile");
    await rerender(0);
    host.setMetadata.mockImplementation(write);
    await rerender(2);
    expect(host.agent.metadata).toMatchObject({ [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: lead.id });
    expect(select().value).toBe(lead.id);
  });

  it("stops a locked apply without clearing the profile and initializes the next draft in place", async () => {
    vi.useFakeTimers();
    const host = createHost({}, "new-workspace");
    host.setModel.mockRejectedValueOnce(locked);
    await mount(2);
    await rerender(2);
    expect(host.setModel).toHaveBeenCalledTimes(1);
    expect(host.agent.metadata).toEqual({ [METADATA_DRAFT_KEY]: true });
    expect(host.setMode).not.toHaveBeenCalled();
    expect(hooks.toast.error).not.toHaveBeenCalled();
    await act(async () => { host.change({ metadata: {}, model: null }); });
    expect(host.agent).toMatchObject(matchingAgent);
    expect(select().disabled).toBe(false);
  });

  it("does not treat similar errors as a creation lock", async () => {
    const host = createHost({}, "new-workspace");
    const other = new Error(locked.message + " Another failure");
    host.setModel.mockRejectedValueOnce(other);
    await mount();
    expect(hooks.toast.error).toHaveBeenCalledWith(other.message);
    expect(host.agent.metadata[METADATA_PROFILE_ID_KEY]).toBe(NONE_PROFILE_ID);
  });

  it("initializes the default when dependencies become ready during draft stamping", async () => {
    const host = createHost();
    const stamp = deferred();
    const writeMetadata = host.setMetadata.getMockImplementation()!;
    host.setMetadata.mockImplementationOnce(async (patch) => { await stamp.promise; await writeMetadata(patch); });
    hooks.settings.mockReturnValue({ status: "loading" });
    hooks.profiles.mockReturnValue({ data: undefined, error: null });
    hooks.state.mockReturnValue({ data: undefined, error: null });
    await mount();
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    expect(select().disabled).toBe(true);
    hooks.settings.mockReturnValue({ status: "ready", values: { enabled: true, defaultProfileId: lead.id } });
    hooks.profiles.mockReturnValue({ data: [lead], error: null });
    hooks.state.mockReturnValue({ data: { lastSelectedProfileId: null }, error: null });
    await rerender();
    expect(host.setProvider).not.toHaveBeenCalled();
    await act(async () => { stamp.resolve(); });
    expect(host.setProvider).toHaveBeenCalledTimes(1);
    expect(host.agent.metadata[METADATA_PROFILE_ID_KEY]).toBe(lead.id);
    expect(host.setMetadata).toHaveBeenCalledTimes(2);
    expect(select().disabled).toBe(false);
  });

  it("sets every non-empty field after provider reset and waits for a matching render", async () => {
    const host = createHost({ ...matchingAgent, provider: "claude", metadata: { [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID } });
    await mount();
    host.holdRenders();
    await choose(lead.id);
    expect(host.setProvider).toHaveBeenCalledWith(lead.provider);
    expect(host.setModel).toHaveBeenCalledWith(lead.model);
    expect(host.setMode).toHaveBeenCalledWith(lead.modeId);
    expect(host.setThinking).toHaveBeenCalledWith(lead.thinkingOptionId);
    expect(host.setOptions).toHaveBeenCalledWith(lead.options);
    expect(host.agent).toMatchObject({ provider: lead.provider, model: lead.model, mode: lead.modeId, thinking: lead.thinkingOptionId, options: lead.options });
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    await act(async () => { host.show({ ...matchingAgent, provider: "claude", metadata: host.agent.metadata }); });
    expect(select().value).toBe(lead.id);
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    await act(async () => { host.show(); });
    expect(select().value).toBe(lead.id);
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    await act(async () => { host.change({ model: "manual-model" }); host.show(); });
    expect(host.agent.metadata[METADATA_PROFILE_ID_KEY]).toBe(NONE_PROFILE_ID);
    expect(host.setMetadata).toHaveBeenCalledTimes(2);
    expect(hooks.remember).toHaveBeenCalledWith({ profileId: lead.id });
  });

  it.each(["model", "mode", "thinking"] as const)("invalidates an existing profile after a manual %s switch", async (field) => {
    const host = createHost(matchingAgent);
    await mount();
    expect(host.setMetadata).not.toHaveBeenCalled();
    await act(async () => { host.change({ [field]: field === "model" ? "manual-model" : null }); });
    expect(select().value).toBe(NONE_PROFILE_ID);
    expect(host.agent.metadata).toMatchObject({ [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID, [METADATA_SOURCE_KEY]: "none" });
    expect(hooks.remember).not.toHaveBeenCalled();
  });

  it.each(["draft", "new-workspace"] as const)("re-stamps and reapplies defaults after %s metadata resets", async (context) => {
    const host = createHost({}, context);
    await mount();
    expect(host.setModel).toHaveBeenCalledTimes(1);
    await act(async () => { host.change({ metadata: {}, model: "manual-model" }); });
    expect(host.setModel).toHaveBeenCalledTimes(2);
    expect(host.setMetadata.mock.calls.filter(([patch]) => patch[METADATA_DRAFT_KEY] === true)).toHaveLength(2);
    expect(select().value).toBe(lead.id);
  });

  it("coordinates inline and overflow mounts even when command references change", async () => {
    const host = createHost();
    const stamp = deferred();
    const writeMetadata = host.setMetadata.getMockImplementation()!;
    host.setMetadata.mockImplementationOnce(async (patch) => { await stamp.promise; await writeMetadata(patch); });
    await mount(2);
    await rerender(2);
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    expect(select(0).disabled).toBe(true);
    expect(select(1).disabled).toBe(true);
    await act(async () => { stamp.resolve(); });
    expect(host.setMetadata).toHaveBeenCalledTimes(2);
    expect(host.setProvider).toHaveBeenCalledTimes(1);
    expect(host.setModel).toHaveBeenCalledTimes(1);
    expect(select(0).value).toBe(lead.id);
    expect(select(1).value).toBe(lead.id);
    await act(async () => { host.change({ metadata: {}, model: "manual-model" }); });
    expect(host.setModel).toHaveBeenCalledTimes(2);
    expect(host.setMetadata).toHaveBeenCalledTimes(4);
  });

  it("skips matching setters and idle initialization without disabling the control", async () => {
    const host = createHost(matchingAgent);
    await mount();
    await rerender();
    expect(select().disabled).toBe(false);
    expect(vi.mocked(Select).mock.calls.every(([props]) => !props.disabled)).toBe(true);
    await choose(lead.id);
    expect(host.setProvider).not.toHaveBeenCalled();
    expect(host.setModel).not.toHaveBeenCalled();
    expect(host.setMode).not.toHaveBeenCalled();
    expect(host.setThinking).not.toHaveBeenCalled();
    expect(host.setOptions).not.toHaveBeenCalled();
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
  });

  it("keeps an already-stamped draft idle while settings are loading", async () => {
    const host = createHost({ metadata: { [METADATA_DRAFT_KEY]: true } });
    hooks.settings.mockReturnValue({ status: "loading" });
    await mount();
    await rerender();
    expect(host.setMetadata).not.toHaveBeenCalled();
    expect(vi.mocked(Select).mock.calls.every(([props]) => !props.disabled)).toBe(true);
  });

  it.each([
    { enabled: false, defaultProfileId: lead.id },
    { enabled: true, defaultProfileId: "deleted" },
    { enabled: true, defaultProfileId: "__last__" },
  ])("settles initialization without a resolved default: %s", async (values) => {
    const host = createHost();
    hooks.settings.mockReturnValue({ status: "ready", values });
    await mount();
    await rerender();
    expect(select().disabled).toBe(false);
    expect(select().value).toBe(NONE_PROFILE_ID);
    expect(host.setMetadata).toHaveBeenCalledTimes(2);
    expect(host.setProvider).not.toHaveBeenCalled();
  });

  it.each([lead.id, NONE_PROFILE_ID])("writes no-profile on initialization failure and clears the error after selecting %s", async (value) => {
    const host = createHost();
    const failure = new Error("model unavailable");
    host.setModel.mockRejectedValueOnce(failure);
    await mount();
    expect(select().value).toBe(NONE_PROFILE_ID);
    expect(host.agent.metadata).toMatchObject({ [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID, [METADATA_SOURCE_KEY]: "none" });
    expect(select().title).toBe("Profile: model unavailable");
    expect(hooks.toast.error).toHaveBeenCalledWith(failure.message);
    await choose(value);
    expect(select().value).toBe(value);
    expect(select().title).toBe("Profile");
  });

  it("clears an initialization error when a reset draft initializes successfully", async () => {
    const host = createHost();
    host.setModel.mockRejectedValueOnce(new Error("model unavailable"));
    await mount();
    expect(select().title).toBe("Profile: model unavailable");
    await act(async () => { host.change({ metadata: {} }); });
    expect(select().value).toBe(lead.id);
    expect(select().title).toBe("Profile");
  });

  it("surfaces metadata failure without a retry loop and retries on a fresh draft", async () => {
    const host = createHost();
    host.setMetadata.mockRejectedValueOnce(new Error("metadata unavailable"));
    await mount();
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    expect(host.agent.metadata[METADATA_DRAFT_KEY]).toBeUndefined();
    expect(select().title).toBe("Profile: metadata unavailable");
    await act(async () => { host.change({ metadata: {} }); });
    expect(select().value).toBe(lead.id);
    expect(select().title).toBe("Profile");
  });

  it("supersedes a pending profile when the user chooses no-profile", async () => {
    const host = createHost({ ...matchingAgent, metadata: { [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID } });
    await mount();
    host.holdRenders();
    await choose(reviewer.id);
    await choose(NONE_PROFILE_ID);
    await act(async () => { host.show(); });
    expect(select().value).toBe(NONE_PROFILE_ID);
    expect(host.setMetadata).toHaveBeenCalledTimes(2);
  });

  it("surfaces a failed no-profile write after initialization fails and lets the user recover", async () => {
    const host = createHost({ metadata: { [METADATA_DRAFT_KEY]: true } });
    host.setModel.mockRejectedValueOnce(new Error("model unavailable"));
    host.setMetadata.mockRejectedValueOnce(new Error("metadata unavailable"));
    await mount();
    expect(host.setMetadata).toHaveBeenCalledTimes(1);
    expect(host.agent.metadata[METADATA_PROFILE_ID_KEY]).toBeUndefined();
    expect(select().title).toBe("Profile: metadata unavailable");
    expect(select().disabled).toBe(false);
    await choose(NONE_PROFILE_ID);
    expect(host.agent.metadata[METADATA_PROFILE_ID_KEY]).toBe(NONE_PROFILE_ID);
    expect(select().title).toBe("Profile");
  });

  it("keeps running agent labels read-only and does not initialize", async () => {
    const host = createHost(matchingAgent, "agent");
    await mount();
    expect(select().disabled).toBe(true);
    expect(select().value).toBe(lead.id);
    expect(host.setMetadata).not.toHaveBeenCalled();
  });

  it("renders English by default and switches to Simplified Chinese without changing the profile", async () => {
    const host = createHost(matchingAgent);
    await mount();
    expect(select().title).toBe("Profile");
    expect(select().options[0]).toMatchObject({ label: "No profile", description: "Do not inject a profile's system prompt" });
    await act(async () => { locale.setLocale("zh-CN"); });
    expect(select().title).toBe("配置文件");
    expect(select().options[0]).toMatchObject({ label: "无配置", description: "不注入配置文件的提示词" });
    expect(select().options[1].label).toBe(lead.name);
    expect(select().value).toBe(lead.id);
    expect(host.setMetadata).not.toHaveBeenCalled();
  });

  it("localizes deleted-profile fallback labels and descriptions", async () => {
    createHost({ metadata: { [METADATA_PROFILE_ID_KEY]: "deleted" } }, "agent");
    await mount();
    expect(select().options.at(-1)).toMatchObject({ value: "deleted", label: "No profile", description: "Profile deleted" });
    await act(async () => { locale.setLocale("zh-CN"); });
    expect(select().options.at(-1)).toMatchObject({ value: "deleted", label: "无配置", description: "配置文件已删除" });
  });

  it("localizes error titles while preserving the provider's error message", async () => {
    const host = createHost();
    host.setModel.mockRejectedValueOnce(new Error("model unavailable"));
    await mount();
    expect(select().title).toBe("Profile: model unavailable");
    await act(async () => { locale.setLocale("zh-CN"); });
    expect(select().title).toBe("配置文件：model unavailable");
    expect(hooks.toast.error).toHaveBeenCalledWith("model unavailable");
  });

  it.each([
    ["en", "Profile deleted. Choose another profile."],
    ["zh-CN", "配置文件已删除，请重新选择"],
  ])("localizes a deleted selection error in %s", async (language, message) => {
    createHost(matchingAgent);
    locale.setLocale(language);
    await mount();
    await act(async () => { await expect(select().onValueChange({ value: "deleted" })).rejects.toThrow(message); });
  });
});
