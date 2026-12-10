import { describe, expect, it, vi } from "vitest";
import type { AgentSessionConfig } from "@getpaseo/protocol/agent-types";
import { METADATA_DRAFT_KEY, METADATA_PROFILE_ID_KEY, METADATA_PROFILE_NAME_KEY, METADATA_SOURCE_KEY, NONE_PROFILE_ID } from "../shared/constants";
import type { AgentProfile } from "../shared/profiles";
import type { DefaultsSettings } from "../shared/settings";
import { handleAgentCreateBefore, type CreateRequest } from "../server/create-hook";

const lead: AgentProfile = {
  id: "lead", name: "Lead", provider: "codex", model: "gpt-5", modeId: "plan",
  thinkingOptionId: "high", systemPrompt: "Lead instructions", options: { fast: true },
};
const reviewer: AgentProfile = { ...lead, id: "reviewer", name: "Reviewer", systemPrompt: "Review instructions" };
const settings: DefaultsSettings = { enabled: true, defaultProfileId: "lead" };
function request(overrides: Partial<CreateRequest> = {}): CreateRequest {
  return {
    config: { provider: "codex", cwd: "E:/workspace" },
    metadata: { [METADATA_DRAFT_KEY]: true },
    workspaceId: "workspace",
    ...overrides,
  };
}
function dependencies(overrides: Partial<{
  profiles: readonly AgentProfile[]; settings: DefaultsSettings; lastSelectedProfileId: string | null;
}> = {}) {
  return {
    profiles: [lead, reviewer], settings, lastSelectedProfileId: null,
    setLastSelectedProfileId: vi.fn(async (_id: string) => {}),
    ...overrides,
  };
}

describe("agent.create.before", () => {
  it.each([
    ["subagent", { parentAgentId: "parent" }],
    ["CLI", { source: "cli" }],
    ["schedule", { scheduled: true }],
    ["unmarked UI request", {}],
  ])("does not inject or remember %s", async (_caller, metadata) => {
    const deps = dependencies();
    const input = request({ metadata });
    await expect(handleAgentCreateBefore(input, deps)).resolves.toBeUndefined();
    expect(deps.setLastSelectedProfileId).not.toHaveBeenCalled();
  });

  it("injects default profile fields only for marked drafts", async () => {
    const deps = dependencies();
    const input = request();
    const result = await handleAgentCreateBefore(input, deps);
    expect(result?.config).toEqual({
      provider: "codex", cwd: "E:/workspace", model: "gpt-5", modeId: "plan",
      thinkingOptionId: "high", providerOptions: { fast: true }, systemPrompt: "Lead instructions",
    });
    expect(result?.metadata).toMatchObject({
      [METADATA_PROFILE_ID_KEY]: "lead", [METADATA_PROFILE_NAME_KEY]: "Lead", [METADATA_SOURCE_KEY]: "default",
    });
    expect(deps.setLastSelectedProfileId).not.toHaveBeenCalled();
  });

  it("does not inject when default selection is disabled or deleted", async () => {
    await expect(handleAgentCreateBefore(request(), dependencies({ settings: { ...settings, enabled: false } }))).resolves.toBeUndefined();
    await expect(handleAgentCreateBefore(request(), dependencies({ settings: { ...settings, defaultProfileId: "deleted" } }))).resolves.toBeUndefined();
  });

  it("never overwrites an existing prompt and learns built-in profile selection", async () => {
    const deps = dependencies();
    const input = request({ config: { provider: "codex", cwd: "E:/workspace", model: "gpt-5", modeId: "plan", thinkingOptionId: "high", systemPrompt: "Review instructions" } });
    const result = await handleAgentCreateBefore(input, deps);
    expect(result?.config).toBe(input.config);
    expect(result?.metadata).toMatchObject({ [METADATA_PROFILE_ID_KEY]: "reviewer", [METADATA_PROFILE_NAME_KEY]: "Reviewer", [METADATA_SOURCE_KEY]: "builtin" });
    expect(deps.setLastSelectedProfileId).toHaveBeenCalledWith("reviewer");
  });

  it("does not overwrite unmatched prompts or learn from unmatched configs", async () => {
    const deps = dependencies();
    const input = request({ config: { provider: "codex", cwd: "E:/workspace", systemPrompt: "user prompt" } });
    await expect(handleAgentCreateBefore(input, deps)).resolves.toBeUndefined();
    expect(deps.setLastSelectedProfileId).not.toHaveBeenCalled();
  });

  it("blocks default injection after manual divergence and marks no profile", async () => {
    const deps = dependencies();
    const input = request({
      config: { provider: "claude", cwd: "E:/workspace" },
      metadata: { [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: "lead", [METADATA_SOURCE_KEY]: "manual" },
    });
    const result = await handleAgentCreateBefore(input, deps);
    expect(result?.config).toBe(input.config);
    expect(result?.metadata).toMatchObject({ [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID, [METADATA_PROFILE_NAME_KEY]: null, [METADATA_SOURCE_KEY]: "none" });
    expect(deps.setLastSelectedProfileId).not.toHaveBeenCalled();
  });

  it("respects the explicit no-profile selection", async () => {
    const input = request({ metadata: { [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID } });
    await expect(handleAgentCreateBefore(input, dependencies())).resolves.toBeUndefined();
  });

  it("applies an explicitly manual profile when defaults are disabled and records it", async () => {
    const deps = dependencies({ settings: { ...settings, enabled: false } });
    const input = request({ config: {
      provider: lead.provider, cwd: "E:/workspace", model: lead.model!,
      modeId: lead.modeId!, thinkingOptionId: lead.thinkingOptionId!,
    }, metadata: {
      [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: "lead", [METADATA_SOURCE_KEY]: "manual",
    } });
    const result = await handleAgentCreateBefore(input, deps);
    expect(result?.config.systemPrompt).toBe("Lead instructions");
    expect(result?.metadata?.[METADATA_SOURCE_KEY]).toBe("manual");
    expect(deps.setLastSelectedProfileId).toHaveBeenCalledWith("lead");
  });

  it("surfaces persistence errors when remembering a built-in selection", async () => {
    const deps = dependencies();
    deps.setLastSelectedProfileId.mockRejectedValue(new Error("disk full"));
    await expect(handleAgentCreateBefore(request({
      config: { provider: "codex", cwd: "E:/workspace", model: "gpt-5", modeId: "plan", thinkingOptionId: "high", systemPrompt: "Lead instructions" },
    }), deps)).rejects.toThrow("disk full");
  });

  it("applies the full default on fast submit across providers without leaking old options", async () => {
    const input = request({ config: {
      provider: "claude", cwd: "E:/workspace", model: "old-model",
      modeId: "old-mode", thinkingOptionId: "old-thinking",
      providerOptions: { oldProviderOnly: true, fast: false },
    } });
    const result = await handleAgentCreateBefore(input, dependencies());
    expect(result?.config).toEqual({
      provider: lead.provider, cwd: input.config.cwd, model: lead.model,
      modeId: lead.modeId, thinkingOptionId: lead.thinkingOptionId,
      providerOptions: lead.options, systemPrompt: lead.systemPrompt,
    });
    expect(result?.metadata?.[METADATA_PROFILE_ID_KEY]).toBe(lead.id);
  });

  it.each([undefined, null, {}])("clears old provider fields when the new profile has no options: %s", async (options) => {
    const profile = { id: "minimal", name: "Minimal", provider: "codex", options };
    const input = request({ config: {
      provider: "claude", cwd: "E:/workspace", model: "old-model", modeId: "old-mode",
      thinkingOptionId: "old-thinking", providerOptions: { oldProviderOnly: true },
    } });
    const result = await handleAgentCreateBefore(input, dependencies({
      profiles: [profile], settings: { ...settings, defaultProfileId: profile.id },
    }));
    expect(result?.config).toEqual({
      provider: "codex", cwd: "E:/workspace", model: undefined, modeId: undefined,
      thinkingOptionId: undefined, providerOptions: undefined,
    });
  });

  it("keeps same-provider options when applying a default before client initialization", async () => {
    const input = request({ config: {
      provider: "codex", cwd: "E:/workspace", model: "old-model",
      providerOptions: { other: true, fast: false },
    } });
    const result = await handleAgentCreateBefore(input, dependencies());
    expect(result?.config.model).toBe(lead.model);
    expect(result?.config.providerOptions).toEqual({ other: true, fast: true });
  });

  it.each(["modeId", "thinkingOptionId"] as const)("invalidates an applied profile when %s is cleared", async (field) => {
    const deps = dependencies();
    const config: AgentSessionConfig = {
      provider: lead.provider, cwd: "E:/workspace", model: lead.model!,
      modeId: lead.modeId!, thinkingOptionId: lead.thinkingOptionId!, [field]: undefined,
    };
    const input = request({ config, metadata: {
      [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: lead.id, [METADATA_SOURCE_KEY]: "default",
    } });
    const result = await handleAgentCreateBefore(input, deps);
    expect(result?.config).toBe(config);
    expect(result?.metadata).toMatchObject({
      [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID, [METADATA_PROFILE_NAME_KEY]: null, [METADATA_SOURCE_KEY]: "none",
    });
    expect(deps.setLastSelectedProfileId).not.toHaveBeenCalled();
  });

  it.each([
    ["manual", true], ["default", true], ["default", false],
  ])("clears deleted %s profile metadata with defaults enabled=%s", async (source, enabled) => {
    const deps = dependencies({ settings: { ...settings, enabled } });
    const input = request({ metadata: {
      [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: "deleted",
      [METADATA_PROFILE_NAME_KEY]: "Deleted", [METADATA_SOURCE_KEY]: source,
    } });
    const result = await handleAgentCreateBefore(input, deps);
    expect(result?.config).toBe(input.config);
    expect(result?.metadata).toMatchObject({
      [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID, [METADATA_PROFILE_NAME_KEY]: null, [METADATA_SOURCE_KEY]: "none",
    });
    expect(deps.setLastSelectedProfileId).not.toHaveBeenCalled();
  });

  it.each(["manual", "default", "builtin"])("clears stale %s labels for unmatched non-empty prompts", async (source) => {
    const deps = dependencies();
    const input = request({
      config: { provider: lead.provider, cwd: "E:/workspace", systemPrompt: "custom instructions", providerOptions: { custom: true } },
      metadata: { [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: lead.id, [METADATA_PROFILE_NAME_KEY]: lead.name, [METADATA_SOURCE_KEY]: source },
    });
    const result = await handleAgentCreateBefore(input, deps);
    expect(result?.config).toBe(input.config);
    expect(result?.metadata).toMatchObject({
      [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID, [METADATA_PROFILE_NAME_KEY]: null, [METADATA_SOURCE_KEY]: "none",
    });
    expect(deps.setLastSelectedProfileId).not.toHaveBeenCalled();
  });

  it("preserves an unmatched prompt with an explicit no-profile selection", async () => {
    const input = request({
      config: { provider: lead.provider, cwd: "E:/workspace", systemPrompt: "custom instructions" },
      metadata: { [METADATA_DRAFT_KEY]: true, [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID },
    });
    await expect(handleAgentCreateBefore(input, dependencies())).resolves.toBeUndefined();
  });
});
