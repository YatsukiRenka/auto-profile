import { resolve } from "node:path";
import type { PluginServerContext, PluginSubscriptionContext } from "@getpaseo/plugin/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import contribute from "../index.server";
import { AutoProfileStateStore } from "../server/state-store";
import { watchStateSubscription, type AutoProfileState } from "../shared/rpc";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe("state subscription registration", () => {
  it.each([true, false])("coordinates subscription cleanup when already aborted=%s", async (aborted) => {
    vi.stubEnv("PASEO_HOME", resolve(".temp", "server-subscription-tests"));
    const subscribe = vi.spyOn(AutoProfileStateStore.prototype, "subscribe");
    const handle = vi.fn();
    const removeHook = vi.fn();
    const server = { handle, registerSettings: vi.fn(), addHook: vi.fn(() => removeHook) };
    const close = contribute(server as unknown as PluginServerContext);
    const registered = handle.mock.calls.find(([contract]) => contract === watchStateSubscription)!;
    const handler = registered[1] as (input: object, context: Pick<PluginSubscriptionContext<AutoProfileState>, "push" | "signal">) => void;
    const controller = new AbortController();
    if (aborted) controller.abort();
    const push = vi.fn(async (_state: AutoProfileState) => {});
    try {
      handler({}, { push, signal: controller.signal });
      expect(subscribe).toHaveBeenCalledTimes(aborted ? 0 : 1);
      if (!aborted) {
        const store = subscribe.mock.contexts[0] as AutoProfileStateStore;
        expect(store["listeners"].size).toBe(1);
        controller.abort();
        expect(store["listeners"].size).toBe(0);
      }
    } finally {
      await close();
    }
    expect(removeHook).toHaveBeenCalledTimes(1);
  });
});
