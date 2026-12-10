import type { ComponentProps, PropsWithChildren } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { Text } from "react-native";
import type { PluginClientContext, PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsRow, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import contribute from "../index.client";
import { SettingsScreen } from "../client/settings-screen";
import { ComposerProfilePill } from "../client/composer-profile-pill";
import { messages } from "../client/translations";
import { LAST_SELECTED_PROFILE_ID } from "../shared/constants";
import { createLocale } from "./locale";

const hooks = vi.hoisted(() => ({ settings: vi.fn(), profiles: vi.fn(), state: vi.fn() }));
vi.mock("@getpaseo/plugin/client", async (importOriginal) => ({
  ...await importOriginal<typeof import("@getpaseo/plugin/client")>(), useSettings: hooks.settings,
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({
  SettingsSection: ({ children }: PropsWithChildren) => children,
  SettingsCard: ({ children }: PropsWithChildren) => children,
  SettingsRow: ({ children }: PropsWithChildren) => children,
  SettingsSwitch: () => null, SettingsSelect: () => null, Select: () => null, useToast: () => ({}),
}));
vi.mock("react-native", () => ({
  View: ({ children }: PropsWithChildren) => children, Text: ({ children }: PropsWithChildren) => children,
}));
vi.mock("../client/use-host-profiles", () => ({ useHostProfiles: hooks.profiles }));
vi.mock("../client/use-plugin-state", () => ({ usePluginState: hooks.state }));

const surface: PluginSurfaceProps = {
  theme: { colors: {
    surface0: "#000000", surface1: "#111111", surface2: "#222222", border: "#333333",
    foreground: "#ffffff", foregroundMuted: "#aaaaaa", accent: "#0000ff", accentForeground: "#ffffff",
    statusSuccess: "#00ff00", statusWarning: "#ffff00", statusDanger: "#ff0000",
  } },
  host: { id: "host", label: "Host" }, layout: { compact: false, platform: "web" },
};
const profile = { id: "lead", name: "Lead", provider: "codex" };
const readySettings = {
  status: "ready", values: { enabled: true, defaultProfileId: LAST_SELECTED_PROFILE_ID },
  revision: "1", saving: false, saveError: null, save: vi.fn(),
};
const labels = {
  en: {
    title: "Auto Profile", command: "Auto Profile: Open settings",
    enabled: "Apply a default profile to new chats", enabledHint: "Applies to new chats. Manual model or profile selections take precedence.",
    default: "Default profile", lastSelected: "Last manually selected profile",
    remembered: "Remembered profile: Lead", empty: "No profile remembered", noRecord: "None yet",
    deleted: "Profile deleted", deletedHint: "The selected profile was deleted. Choose another profile; no default profile is currently applied.",
    rememberedDeleted: "The remembered profile was deleted", loading: "Loading Auto Profile…",
    error: "Unable to load Auto Profile", saveError: "Save failed",
  },
  "zh-CN": {
    title: "自动配置", command: "自动配置：打开设置",
    enabled: "新建会话默认注入配置文件", enabledHint: "仅应用于新建聊天；手动选择其他模型或配置文件时遵循当前选择。",
    default: "默认配置文件", lastSelected: "上次主动选择的配置文件",
    remembered: "当前记忆：Lead", empty: "当前尚无记录", noRecord: "暂无记录",
    deleted: "配置文件已删除", deletedHint: "指定配置文件已删除，请重新选择；当前不会注入默认配置。",
    rememberedDeleted: "记忆的配置文件已删除", loading: "正在读取自动配置…",
    error: "无法读取自动配置", saveError: "保存失败",
  },
};
let renderer: ReactTestRenderer | undefined;
let locale: ReturnType<typeof createLocale>;
let consoleError: ReturnType<typeof vi.spyOn>;
async function mount() { await act(async () => { renderer = create(locale.wrap(<SettingsScreen {...surface} />)); }); }
function select(): ComponentProps<typeof SettingsSelect> { return renderer!.root.findByType(SettingsSelect).props as ComponentProps<typeof SettingsSelect>; }
function row(): ComponentProps<typeof SettingsRow> { return renderer!.root.findByType(SettingsRow).props as ComponentProps<typeof SettingsRow>; }
beforeAll(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => {
  vi.clearAllMocks();
  locale = createLocale();
  hooks.settings.mockReturnValue(readySettings);
  hooks.profiles.mockReturnValue({ data: [profile], error: null });
  hooks.state.mockReturnValue({ data: { lastSelectedProfileId: profile.id }, error: null });
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  if (renderer) await act(async () => { renderer!.unmount(); });
  renderer = undefined;
  locale.runtime.dispose();
  for (const [message] of consoleError.mock.calls) expect(String(message)).toMatch(/^react-test-renderer is deprecated/);
  vi.restoreAllMocks();
});

describe.each(["en", "zh-CN"] as const)("SettingsScreen in %s", (language) => {
  beforeEach(() => { locale.setLocale(language); });

  it("renders settings labels, descriptions and interpolated profile names", async () => {
    await mount();
    const expected = labels[language];
    expect(renderer!.root.findByType(SettingsSection).props.title).toBe(expected.title);
    expect(renderer!.root.findByType(SettingsSwitch).props).toMatchObject({ label: expected.enabled, hint: expected.enabledHint });
    expect(select()).toMatchObject({ label: expected.default, hint: expected.remembered });
    expect(select().options).toEqual([{ value: LAST_SELECTED_PROFILE_ID, label: expected.lastSelected }, { value: profile.id, label: profile.name }]);
    expect(row().label).toBe(expected.lastSelected);
    expect(renderer!.root.findByType(Text).props.children).toBe(profile.name);
  });

  it("renders an empty remembered selection", async () => {
    hooks.state.mockReturnValue({ data: { lastSelectedProfileId: null }, error: null });
    await mount();
    expect(select().hint).toBe(labels[language].empty);
    expect(renderer!.root.findByType(Text).props.children).toBe(labels[language].noRecord);
  });

  it("renders deleted default and remembered profile states", async () => {
    hooks.settings.mockReturnValue({ ...readySettings, values: { enabled: true, defaultProfileId: "deleted" } });
    hooks.state.mockReturnValue({ data: { lastSelectedProfileId: "deleted" }, error: null });
    await mount();
    expect(select().hint).toBe(labels[language].deletedHint);
    expect(select().options.at(-1)).toEqual({ value: "deleted", label: labels[language].deleted });
    expect(row().hint).toBe(labels[language].rememberedDeleted);
    expect(renderer!.root.findByType(Text).props.children).toBe(labels[language].noRecord);
  });

  it("renders loading without changing settings", async () => {
    hooks.settings.mockReturnValue({ status: "loading" });
    await mount();
    expect(row().label).toBe(labels[language].loading);
    expect(readySettings.save).not.toHaveBeenCalled();
  });

  it("renders a load error and preserves the host's error text", async () => {
    hooks.profiles.mockReturnValue({ data: undefined, error: new Error("host offline") });
    await mount();
    expect(row()).toMatchObject({ label: labels[language].error, error: "host offline" });
  });

  it("renders a save error", async () => {
    hooks.settings.mockReturnValue({ ...readySettings, saveError: "disk full" });
    await mount();
    const rows = renderer!.root.findAllByType(SettingsRow);
    expect(rows.at(-1)!.props).toMatchObject({ label: labels[language].saveError, error: "disk full" });
  });
});

describe("translation resources and registrations", () => {
  it("updates settings immediately when the app language changes", async () => {
    await mount();
    expect(select().label).toBe(labels.en.default);
    await act(async () => { locale.setLocale("zh-CN"); });
    expect(select().label).toBe(labels["zh-CN"].default);
    expect(select().hint).toBe(labels["zh-CN"].remembered);
    expect(readySettings.save).not.toHaveBeenCalled();
  });

  it("resolves persistent settings and Command Center titles in the app language", () => {
    const removeComposer = vi.fn();
    const removeSettings = vi.fn();
    const removeCommand = vi.fn();
    const client = {
      addComposerItem: vi.fn(() => removeComposer),
      addSettingsScreen: vi.fn((_entry: Parameters<PluginClientContext["addSettingsScreen"]>[0]) => removeSettings),
      addCommandCenterItem: vi.fn((_entry: Parameters<PluginClientContext["addCommandCenterItem"]>[0]) => removeCommand),
    };
    const stop = contribute(client as unknown as PluginClientContext);
    const settings = client.addSettingsScreen.mock.calls[0][0];
    const command = client.addCommandCenterItem.mock.calls[0][0];
    expect("title" in command).toBe(true);
    if (!("title" in command)) throw new Error("Expected a titled command");
    for (const language of ["en", "zh-CN"] as const) {
      locale.setLocale(language);
      expect(locale.runtime.resolve(settings.title)).toBe(labels[language].title);
      expect(locale.runtime.resolve(command.title)).toBe(labels[language].command);
    }
    expect(command.keywords).toEqual(expect.arrayContaining(["auto-profile", "profile", "settings", "配置文件", "设置"]));
    stop();
    expect(removeComposer).toHaveBeenCalledOnce();
    expect(removeSettings).toHaveBeenCalledOnce();
    expect(removeCommand).toHaveBeenCalledOnce();
  });

  it("provides complete Chinese resources and English fallback", () => {
    function paths(resource: object, prefix = ""): string[] {
      return Object.entries(resource).flatMap(([key, value]) =>
        typeof value === "string" ? [prefix + key] : paths(value, prefix + key + "."),
      );
    }
    expect(paths(messages.resources["zh-CN"])).toEqual(paths(messages.resources.en));
    locale.setLocale("fr");
    expect(locale.runtime.t(messages, "settings.title")).toBe("Auto Profile");
    expect(locale.runtime.t(messages, "composer.noProfile")).toBe("No profile");
  });

  it("registers the active profile pill and removes it with the other contributions", () => {
    const removed: string[] = [];
    const client = {
      addComposerItem: vi.fn(() => () => { removed.push("composer"); }),
      addSettingsScreen: vi.fn(() => () => { removed.push("settings"); }),
      addCommandCenterItem: vi.fn(() => () => { removed.push("command"); }),
      addComposerPillItem: vi.fn((_entry: Parameters<PluginClientContext["addComposerPillItem"]>[0]) =>
        () => { removed.push("pill"); },
      ),
    };
    const stop = contribute(client as unknown as PluginClientContext);
    const entry = client.addComposerPillItem.mock.calls[0][0];
    expect(entry).toMatchObject({ id: "active-profile", Component: ComposerProfilePill });
    for (const language of ["en", "zh-CN"] as const) {
      locale.setLocale(language);
      expect(locale.runtime.resolve(entry.title)).toBe(language === "en" ? "Profile" : "配置文件");
    }
    stop();
    expect(removed).toEqual(["pill", "command", "settings", "composer"]);
  });
});
