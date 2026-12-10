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
  renderer = undefined;
  locale.runtime.dispose();
  for (const [message] of consoleError.mock.calls) {
    expect(String(message)).toMatch(/^react-test-renderer is deprecated/);
  }
  vi.restoreAllMocks();
});

describe("ComposerProfileControl", () => {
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
