import type { ComponentProps, PropsWithChildren } from "react";
import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import type { PluginComposerPillItemProps, PluginComposerPillPopoverProps } from "@getpaseo/plugin/client";
import { ComposerPill, Select } from "@getpaseo/plugin/client/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Text, View } from "react-native";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ComposerProfilePill } from "../client/composer-profile-pill";
import { METADATA_PROFILE_ID_KEY, METADATA_PROFILE_NAME_KEY, METADATA_SOURCE_KEY, NONE_PROFILE_ID } from "../shared/constants";
import type { AgentProfile } from "../shared/profiles";
import { createLocale } from "./locale";

const hooks = vi.hoisted(() => ({ agent: vi.fn(), profiles: vi.fn(), composer: vi.fn(), rpc: vi.fn() }));
vi.mock("@getpaseo/plugin/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@getpaseo/plugin/client")>(),
  useAgent: hooks.agent, useComposer: hooks.composer, useRpc: hooks.rpc,
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({ ComposerPill: () => null, Select: () => null }));
vi.mock("react-native", () => ({
  View: ({ children }: PropsWithChildren) => children, Text: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../client/use-host-profiles", () => ({ useHostProfiles: hooks.profiles }));

const profile: AgentProfile = { id: "lead", name: "Lead", provider: "codex", model: "gpt-5", modeId: "plan", thinkingOptionId: "high" };
const surface: PluginComposerPillItemProps = {
  theme: { colors: {
    surface0: "#000000", surface1: "#111111", surface2: "#222222", border: "#333333",
    foreground: "#ffffff", foregroundMuted: "#aaaaaa", accent: "#0000ff", accentForeground: "#ffffff",
    statusSuccess: "#00ff00", statusWarning: "#ffff00", statusDanger: "#ff0000",
  } },
  host: { id: "host", label: "Host" }, layout: { compact: true, platform: "web" },
  workspaceId: "workspace", agentId: "agent", openScreen: vi.fn(), openPopover: vi.fn(),
};
const labels = {
  en: {
    noProfile: "No profile", title: "Profile: Lead", deleted: "Profile deleted",
    sources: { default: "Source: Default", manual: "Source: Manual", builtin: "Source: Built-in", none: "Source: None" },
    promptNote: "Profile prompts apply only when a chat is created.",
  },
  "zh-CN": {
    noProfile: "无配置", title: "配置文件：Lead", deleted: "配置文件已删除",
    sources: { default: "来源：默认", manual: "来源：手动选择", builtin: "来源：内置选择器", none: "来源：无" },
    promptNote: "配置提示词仅在创建会话时生效。",
  },
};
let snapshot: Pick<PluginAgentSnapshot, "metadata"> | null;
let renderer: ReactTestRenderer | undefined;
let locale: ReturnType<typeof createLocale>;
let consoleError: ReturnType<typeof vi.spyOn>;
async function mount(props = surface) {
  await act(async () => { renderer = create(locale.wrap(<ComposerProfilePill {...props} />)); });
}
async function rerender(props = surface) {
  await act(async () => { renderer!.update(locale.wrap(<ComposerProfilePill {...props} />)); });
}
function pill(): ComponentProps<typeof ComposerPill> {
  return renderer!.root.findByType(ComposerPill).props as ComponentProps<typeof ComposerPill>;
}
function texts() { return renderer!.root.findAllByType(Text).map((node) => node.props.children); }
async function openSummary() {
  await act(async () => { await pill().onPress(); });
  const openPopover = vi.mocked(surface.openPopover);
  expect(openPopover).toHaveBeenCalledOnce();
  const Content = openPopover.mock.calls[0][0];
  const props: PluginComposerPillPopoverProps = { ...surface, close: vi.fn() };
  await act(async () => { renderer!.update(locale.wrap(<Content {...props} />)); });
}
beforeAll(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => {
  vi.clearAllMocks();
  locale = createLocale();
  snapshot = { metadata: {
    [METADATA_PROFILE_ID_KEY]: profile.id, [METADATA_PROFILE_NAME_KEY]: "Saved Lead", [METADATA_SOURCE_KEY]: "default",
  } };
  hooks.agent.mockImplementation((_id: string, selector: (agent: Pick<PluginAgentSnapshot, "metadata">) => unknown) =>
    snapshot ? selector(snapshot) : null,
  );
  hooks.profiles.mockReturnValue({ data: [profile], error: null });
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  if (renderer) await act(async () => { renderer!.unmount(); });
  renderer = undefined;
  locale.runtime.dispose();
  for (const [message] of consoleError.mock.calls) expect(String(message)).toMatch(/^react-test-renderer is deprecated/);
  vi.restoreAllMocks();
});

describe("ComposerProfilePill visibility", () => {
  it("renders nothing on wide layouts without reading agent state", async () => {
    await mount({ ...surface, layout: { ...surface.layout, compact: false } });
    expect(renderer!.toJSON()).toBeNull();
    expect(hooks.agent).not.toHaveBeenCalled();
    expect(hooks.profiles).not.toHaveBeenCalled();
  });

  it("renders nothing without an agent ID", async () => {
    await mount({ ...surface, agentId: "" });
    expect(renderer!.toJSON()).toBeNull();
    expect(hooks.agent).not.toHaveBeenCalled();
  });
});

describe.each(["en", "zh-CN"] as const)("ComposerProfilePill in %s", (language) => {
  beforeEach(() => { locale.setLocale(language); });

  it("uses the live profile name ahead of the saved name", async () => {
    await mount();
    expect(pill()).toMatchObject({ icon: "UserCog", label: profile.name, title: labels[language].title });
    expect(hooks.agent.mock.calls.every(([id]) => id === surface.agentId)).toBe(true);
  });

  it("keeps the saved name when the profile was deleted", async () => {
    hooks.profiles.mockReturnValue({ data: [], error: null });
    await mount();
    expect(pill().label).toBe("Saved Lead");
    await openSummary();
    expect(texts()).toEqual(["Saved Lead", labels[language].sources.default, labels[language].deleted, labels[language].promptNote]);
  });

  it("uses the saved name while host profiles are unavailable", async () => {
    hooks.profiles.mockReturnValue({ data: undefined, error: null });
    await mount();
    expect(pill().label).toBe("Saved Lead");
  });

  it.each([undefined, NONE_PROFILE_ID])("shows No profile for profile ID %s even with a saved name", async (id) => {
    snapshot = { metadata: { [METADATA_PROFILE_NAME_KEY]: "Stale name", [METADATA_SOURCE_KEY]: "manual",
      ...(id === undefined ? {} : { [METADATA_PROFILE_ID_KEY]: id }),
    } };
    await mount();
    expect(pill().label).toBe(labels[language].noProfile);
    await openSummary();
    expect(texts()).toEqual([labels[language].noProfile, labels[language].sources.none, labels[language].promptNote]);
  });

  it("shows No profile when neither a live nor a saved name exists", async () => {
    snapshot = { metadata: { [METADATA_PROFILE_ID_KEY]: "deleted" } };
    await mount();
    expect(pill().label).toBe(labels[language].noProfile);
    await openSummary();
    expect(texts()).toContain(labels[language].deleted);
  });

  it("shows No profile when the agent snapshot is unavailable", async () => {
    snapshot = null;
    await mount();
    expect(pill().label).toBe(labels[language].noProfile);
  });

  it.each(["default", "manual", "builtin", "none"] as const)("opens a read-only summary with source %s", async (source) => {
    snapshot = { metadata: { [METADATA_PROFILE_ID_KEY]: profile.id, [METADATA_SOURCE_KEY]: source } };
    await mount();
    await openSummary();
    expect(texts()).toEqual([profile.name, labels[language].sources[source], "codex / gpt-5 / plan / high", labels[language].promptNote]);
    expect(renderer!.root.findByType(View).props.style).toMatchObject({ padding: 16, backgroundColor: surface.theme.colors.surface0 });
    for (const node of renderer!.root.findAllByType(Text)) {
      expect([surface.theme.colors.foreground, surface.theme.colors.foregroundMuted]).toContain(node.props.style.color);
    }
    expect(renderer!.root.findAllByType(Select)).toHaveLength(0);
    expect(hooks.composer).not.toHaveBeenCalled();
    expect(hooks.rpc).not.toHaveBeenCalled();
    expect(surface.openScreen).not.toHaveBeenCalled();
  });
});

it("updates live names and follows app language changes", async () => {
  await mount();
  hooks.profiles.mockReturnValue({ data: [{ ...profile, name: "Renamed" }], error: null });
  await rerender();
  expect(pill().label).toBe("Renamed");
  await act(async () => { locale.setLocale("zh-CN"); });
  expect(pill().title).toBe("配置文件：Renamed");
  await openSummary();
  expect(texts()).toContain(labels["zh-CN"].sources.default);
  await act(async () => { locale.setLocale("en"); });
  expect(texts()).toContain(labels.en.sources.default);
  expect(texts()).toContain(labels.en.promptNote);
});
