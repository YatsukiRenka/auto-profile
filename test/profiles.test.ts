import { describe, expect, it } from "vitest";
import { doesConfigMatchProfile, matchProfileByConfig, parseAgentProfiles, resolveDefaultProfile, type AgentProfile } from "../shared/profiles";
import { LAST_SELECTED_PROFILE_ID } from "../shared/constants";

const lead: AgentProfile = {
  id: "lead", name: "Lead", provider: "codex", model: "gpt-5", modeId: "plan",
  thinkingOptionId: "high", systemPrompt: "Lead instructions", options: { fast: true },
};
const reviewer: AgentProfile = {
  ...lead, id: "reviewer", name: "Reviewer", systemPrompt: "Review instructions",
};

describe("host profiles", () => {
  it("parses profiles and preserves provider-specific fields", () => {
    expect(parseAgentProfiles([{ ...lead, extra: "kept" }])).toEqual([{ ...lead, extra: "kept" }]);
    expect(parseAgentProfiles(undefined)).toEqual([]);
    expect(() => parseAgentProfiles([{ id: "broken" }])).toThrow();
  });

  it("resolves explicit, remembered, missing and disabled defaults", () => {
    expect(resolveDefaultProfile([lead], "lead", null)).toEqual(lead);
    expect(resolveDefaultProfile([lead], LAST_SELECTED_PROFILE_ID, "lead")).toEqual(lead);
    expect(resolveDefaultProfile([lead], LAST_SELECTED_PROFILE_ID, null)).toBeNull();
    expect(resolveDefaultProfile([lead], "deleted", "lead")).toBeNull();
  });

  it.each([
    ["provider", { provider: "claude" }],
    ["model", { model: "other" }],
    ["mode", { modeId: "build" }],
    ["thinking", { thinkingOptionId: "low" }],
  ])("detects divergence in %s", (_field, changes) => {
    expect(doesConfigMatchProfile({ provider: "codex", model: "gpt-5", modeId: "plan", thinkingOptionId: "high", ...changes }, lead)).toBe(false);
  });

  it("ignores profile fields that are empty", () => {
    expect(doesConfigMatchProfile({ provider: "codex", model: "other", modeId: null }, { id: "x", name: "X", provider: "codex", model: null, modeId: " " })).toBe(true);
  });

  it("distinguishes same-model profiles by exact system prompt", () => {
    const config = { provider: "codex", model: "gpt-5", modeId: "plan", thinkingOptionId: "high", systemPrompt: "Review instructions" };
    expect(matchProfileByConfig([lead, reviewer], config)).toEqual(reviewer);
  });

  it("matches a unique prompt when mode or thinking changed", () => {
    expect(matchProfileByConfig([lead, reviewer], {
      provider: "codex", model: "gpt-5", modeId: "build", thinkingOptionId: "low", systemPrompt: "Lead instructions",
    })).toEqual(lead);
  });

  it("does not match a unique prompt after provider or model changes", () => {
    expect(matchProfileByConfig([lead], { provider: "claude", model: "gpt-5", systemPrompt: "Lead instructions" })).toBeNull();
    expect(matchProfileByConfig([lead], { provider: "codex", model: "other", systemPrompt: "Lead instructions" })).toBeNull();
  });

  it("rejects ambiguous profile matches", () => {
    const noPrompt = { ...lead, systemPrompt: null };
    expect(matchProfileByConfig([{ ...noPrompt, id: "a" }, { ...noPrompt, id: "b" }], { provider: "codex", model: "gpt-5" })).toBeNull();
    expect(matchProfileByConfig([lead, { ...lead, id: "lead-copy" }], {
      provider: "codex", model: "gpt-5", modeId: "plan", thinkingOptionId: "high", systemPrompt: "Lead instructions",
    })).toBeNull();
  });
});
