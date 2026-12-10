import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { focusManager, onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useHostProfiles } from "../client/use-host-profiles";

const mocks = vi.hoisted(() => ({ paseo: vi.fn(), getConfig: vi.fn() }));
vi.mock("@getpaseo/plugin/client", () => ({ usePaseo: mocks.paseo }));
const profile = { id: "lead", name: "Lead", provider: "codex" };

interface ConfigObserver {
  snapshot(): void;
  update(): void;
  error(error: unknown): void;
}

let renderer: ReactTestRenderer | undefined;
let current: ReturnType<typeof useHostProfiles>;
let queryClient: QueryClient;
let consoleError: ReturnType<typeof vi.spyOn>;
function Probe() { current = useHostProfiles(); return null; }
async function flush() { await act(async () => { await vi.runAllTimersAsync(); }); }
async function mount() {
  await act(async () => { renderer = create(<QueryClientProvider client={queryClient}><Probe /></QueryClientProvider>); });
  await flush();
}
function observe(ready = Promise.resolve()) {
  const unsubscribe = vi.fn();
  const release = vi.fn(async () => {});
  const subscribe = vi.fn((_observer: ConfigObserver) => unsubscribe);
  const observeEvents = vi.fn(() => ({ ready, subscribe, release }));
  mocks.paseo.mockReturnValue({ observeEvents, config: { get: mocks.getConfig } });
  return { unsubscribe, release, subscribe, observeEvents, callbacks: () => subscribe.mock.calls[0][0] };
}
beforeAll(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); });
afterAll(() => { vi.unstubAllGlobals(); });
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  onlineManager.setOnline(true);
  focusManager.setFocused(true);
  mocks.getConfig.mockResolvedValue({ config: { agentProfiles: [profile] } });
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
    expect(String(message)).toMatch(/^react-test-renderer is deprecated|^auto-profile: config subscription failed/);
  }
  vi.restoreAllMocks();
});

describe("host profile subscription recovery", () => {
  it("keeps loaded profiles usable after a disconnect without another config event", async () => {
    const observation = observe();
    await mount();
    const failure = new Error("connection interrupted");
    await act(async () => { observation.callbacks().error(failure); });
    expect(current.error).toBeNull();
    expect(current.data).toEqual([profile]);
    expect(consoleError).toHaveBeenCalledWith("auto-profile: config subscription failed", failure);
  });

  it("logs readiness errors without poisoning loaded profiles", async () => {
    let reject!: (error: Error) => void;
    const ready = new Promise<void>((_resolve, fail) => { reject = fail; });
    const observation = observe(ready);
    await mount();
    const failure = new Error("initial connection failed");
    await act(async () => { reject(failure); });
    expect(current.error).toBeNull();
    expect(current.data).toEqual([profile]);
    expect(consoleError).toHaveBeenCalledWith("auto-profile: config subscription failed", failure);
  });

  it("logs non-Error subscription failures without blocking query data", async () => {
    const observation = observe();
    await mount();
    await act(async () => { observation.callbacks().error("offline"); });
    expect(current.error).toBeNull();
    expect(current.data).toEqual([profile]);
    expect(consoleError).toHaveBeenCalledWith("auto-profile: config subscription failed", "offline");
  });

  it.each(["reconnect", "focus"] as const)("refreshes profiles on %s after a subscription disconnect without another config event", async (event) => {
    const observation = observe();
    await mount();
    await act(async () => { observation.callbacks().error(new Error("connection interrupted")); });
    mocks.getConfig.mockClear();
    const renamed = { ...profile, name: "Renamed" };
    mocks.getConfig.mockResolvedValue({ config: { agentProfiles: [renamed] } });
    await act(async () => {
      if (event === "reconnect") { onlineManager.setOnline(false); onlineManager.setOnline(true); }
      else { focusManager.setFocused(false); focusManager.setFocused(true); }
    });
    await flush();
    expect(mocks.getConfig).toHaveBeenCalledOnce();
    expect(current.data).toEqual([renamed]);
    expect(current.error).toBeNull();
  });

  it("continues refreshing profiles on config changes", async () => {
    const observation = observe();
    await mount();
    mocks.getConfig.mockResolvedValue({ config: { agentProfiles: [] } });
    await act(async () => { observation.callbacks().update(); });
    await flush();
    expect(mocks.getConfig).toHaveBeenCalledTimes(2);
    expect(current.data).toEqual([]);
    expect(current.error).toBeNull();
  });

  it("surfaces an initial config fetch failure", async () => {
    observe();
    const failure = new Error("config fetch unavailable");
    mocks.getConfig.mockRejectedValue(failure);
    await mount();
    expect(current.error).toBe(failure);
    expect(current.data).toBeUndefined();
  });

  it("surfaces a config refetch failure even with cached profiles and recovers on reconnect", async () => {
    const observation = observe();
    await mount();
    const failure = new Error("config fetch disconnected");
    mocks.getConfig.mockRejectedValue(failure);
    await act(async () => { observation.callbacks().update(); });
    await flush();
    expect(current.error).toBe(failure);
    expect(current.data).toEqual([profile]);
    mocks.getConfig.mockResolvedValue({ config: { agentProfiles: [] } });
    await act(async () => { onlineManager.setOnline(false); onlineManager.setOnline(true); });
    await flush();
    expect(current.error).toBeNull();
    expect(current.data).toEqual([]);
  });

  it("releases the observation and ignores late subscription callbacks after unmount", async () => {
    const observation = observe();
    await mount();
    expect(observation.observeEvents).toHaveBeenCalledWith(["status.daemon_config_changed"]);
    await act(async () => { renderer!.unmount(); });
    renderer = undefined;
    observation.callbacks().error(new Error("late error"));
    observation.callbacks().snapshot();
    observation.callbacks().update();
    expect(observation.unsubscribe).toHaveBeenCalledTimes(1);
    expect(observation.release).toHaveBeenCalledTimes(1);
    expect(consoleError.mock.calls.filter(([message]: unknown[]) => String(message).startsWith("auto-profile:"))).toEqual([]);
  });
});
