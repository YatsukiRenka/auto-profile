import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { usePluginState } from "../client/use-plugin-state";
import type { AutoProfileState } from "../shared/rpc";

const hooks = vi.hoisted(() => ({ subscription: vi.fn(), getState: vi.fn() }));
vi.mock("@getpaseo/plugin/client", () => ({
  useRpc: () => hooks.getState, useSubscription: hooks.subscription,
}));

let current: ReturnType<typeof usePluginState>;
let renderer: ReactTestRenderer | undefined;
let queryClient: QueryClient;
let consoleError: ReturnType<typeof vi.spyOn>;
function Probe() { current = usePluginState(); return null; }
function content() { return <QueryClientProvider client={queryClient}><Probe /></QueryClientProvider>; }
async function flush() { await act(async () => { await vi.runAllTimersAsync(); }); }
async function mount() {
  await act(async () => { renderer = create(content()); });
  await flush();
}
async function rerender() {
  await act(async () => { renderer!.update(content()); });
  await flush();
}
beforeAll(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  onlineManager.setOnline(true);
  focusManager.setFocused(true);
  hooks.getState.mockResolvedValue({ lastSelectedProfileId: "lead" });
  hooks.subscription.mockReturnValue({ status: "live" });
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  if (renderer) await act(async () => { renderer!.unmount(); });
  renderer = undefined;
  queryClient.clear();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  for (const [message] of consoleError.mock.calls) {
    expect(String(message)).toMatch(/^react-test-renderer is deprecated|^auto-profile: state subscription (closed|failed)/);
  }
  vi.restoreAllMocks();
});

describe("profile state subscription recovery", () => {
  it.each(["closed", "error"] as const)("keeps query data usable and refreshes once when the subscription becomes %s", async (status) => {
    await mount();
    expect(current.data).toEqual({ lastSelectedProfileId: "lead" });
    const failure = new Error("connection interrupted");
    let resolve!: (state: AutoProfileState) => void;
    hooks.getState.mockReturnValue(new Promise<AutoProfileState>((done) => { resolve = done; }));
    hooks.subscription.mockReturnValue(status === "error" ? { status, error: failure } : { status });
    await rerender();
    expect(current.data).toEqual({ lastSelectedProfileId: "lead" });
    expect(current.error).toBeNull();
    expect(hooks.getState).toHaveBeenCalledTimes(2);
    await act(async () => { resolve({ lastSelectedProfileId: "reviewer" }); });
    await flush();
    expect(current.data).toEqual({ lastSelectedProfileId: "reviewer" });
    expect(current.error).toBeNull();
    expect(hooks.getState).toHaveBeenCalledTimes(2);
    if (status === "error") expect(consoleError).toHaveBeenCalledWith("auto-profile: state subscription failed", failure);
    else expect(consoleError).toHaveBeenCalledWith("auto-profile: state subscription closed");
    await rerender();
    expect(hooks.getState).toHaveBeenCalledTimes(2);
  });

  it.each(["reconnect", "focus"] as const)("refreshes on %s while the subscription stays closed", async (event) => {
    hooks.subscription.mockReturnValue({ status: "closed" });
    await mount();
    hooks.getState.mockClear();
    hooks.getState.mockResolvedValue({ lastSelectedProfileId: "reviewer" });
    await act(async () => {
      if (event === "reconnect") { onlineManager.setOnline(false); onlineManager.setOnline(true); }
      else { focusManager.setFocused(false); focusManager.setFocused(true); }
    });
    await flush();
    expect(hooks.getState).toHaveBeenCalledOnce();
    expect(current.data).toEqual({ lastSelectedProfileId: "reviewer" });
    expect(current.error).toBeNull();
  });

  it("surfaces an initial getStateRpc failure", async () => {
    const failure = new Error("state RPC unavailable");
    hooks.getState.mockRejectedValue(failure);
    await mount();
    expect(current.error).toBe(failure);
    expect(current.data).toBeUndefined();
  });

  it("surfaces a getStateRpc refetch failure even with cached data and recovers on reconnect", async () => {
    await mount();
    const failure = new Error("state RPC disconnected");
    hooks.getState.mockRejectedValue(failure);
    hooks.subscription.mockReturnValue({ status: "error", error: new Error("subscription disconnected") });
    await rerender();
    expect(current.error).toBe(failure);
    expect(current.data).toEqual({ lastSelectedProfileId: "lead" });
    hooks.getState.mockResolvedValue({ lastSelectedProfileId: "reviewer" });
    await act(async () => { onlineManager.setOnline(false); onlineManager.setOnline(true); });
    await flush();
    expect(current.error).toBeNull();
    expect(current.data).toEqual({ lastSelectedProfileId: "reviewer" });
  });

  it("continues applying live state events to the query cache", async () => {
    await mount();
    const next: AutoProfileState = { lastSelectedProfileId: "reviewer" };
    await act(async () => { hooks.subscription.mock.calls.at(-1)![2](next); });
    await flush();
    expect(current.data).toEqual(next);
    expect(current.error).toBeNull();
    expect(hooks.getState).toHaveBeenCalledOnce();
  });
});
