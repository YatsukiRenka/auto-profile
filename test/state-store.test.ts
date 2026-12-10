import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoProfileStateStore } from "../server/state-store";

let root: string;
beforeEach(async () => {
  const directory = resolve(".temp", "state-store-tests");
  await mkdir(directory, { recursive: true });
  root = await mkdtemp(join(directory, "state-"));
});
afterEach(() => { vi.restoreAllMocks(); });

describe("runtime state persistence", () => {
  it("starts with no remembered profile when state file is missing", async () => {
    const store = new AutoProfileStateStore(root);
    await expect(store.get()).resolves.toEqual({ lastSelectedProfileId: null });
    await store.close();
  });

  it("persists and restores a profile with atomic temp-file rename", async () => {
    const store = new AutoProfileStateStore(root);
    await store.setLastSelectedProfileId("lead");
    expect(JSON.parse(await readFile(store.filePath, "utf8"))).toEqual({ lastSelectedProfileId: "lead" });
    expect(await readdir(dirname(store.filePath))).toEqual(["state.json"]);
    const restored = new AutoProfileStateStore(root);
    await expect(restored.get()).resolves.toEqual({ lastSelectedProfileId: "lead" });
    await restored.close();
    await store.close();
  });

  it("serializes concurrent writes and broadcasts them in order", async () => {
    const store = new AutoProfileStateStore(root);
    const received: unknown[] = [];
    const stop = store.subscribe((state) => { received.push(state); });
    await Promise.all([store.setLastSelectedProfileId("lead"), store.setLastSelectedProfileId("reviewer")]);
    expect(received).toEqual([{ lastSelectedProfileId: "lead" }, { lastSelectedProfileId: "reviewer" }]);
    await expect(store.get()).resolves.toEqual({ lastSelectedProfileId: "reviewer" });
    stop();
    await store.setLastSelectedProfileId(null);
    expect(received).toHaveLength(2);
    await store.close();
  });

  it("does not notify for unchanged selections", async () => {
    const store = new AutoProfileStateStore(root);
    const listener = vi.fn();
    store.subscribe(listener);
    await store.setLastSelectedProfileId("lead");
    await store.setLastSelectedProfileId("lead");
    expect(listener).toHaveBeenCalledTimes(1);
    await store.close();
  });

  it.each(["broken JSON", JSON.stringify({ lastSelectedProfileId: 1 })])("surfaces invalid persisted state: %s", async (raw) => {
    const filePath = join(root, "plugin-data", "auto-profile", "state.json");
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, raw);
    const store = new AutoProfileStateStore(root);
    await expect(store.get()).rejects.toThrow();
    expect(await readFile(filePath, "utf8")).toBe(raw);
    await store.close();
  });

  it("surfaces file-system failure instead of returning a success-shaped default", async () => {
    const store = new AutoProfileStateStore(root);
    await store.get();
    await writeFile(join(root, "plugin-data"), "not a directory");
    await expect(store.setLastSelectedProfileId("lead")).rejects.toThrow();
    await expect(store.get()).resolves.toEqual({ lastSelectedProfileId: null });
    await store.close();
  });

  it("handles corrupt startup rejection before a caller awaits it and still surfaces the error", async () => {
    const filePath = join(root, "plugin-data", "auto-profile", "state.json");
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, "invalid JSON");
    const unhandled = vi.fn();
    process.on("unhandledRejection", unhandled);
    const store = new AutoProfileStateStore(root);
    const listener = vi.fn();
    store.subscribe(listener);
    try {
      await new Promise((resolve) => setTimeout(resolve, 25));
      expect(unhandled).not.toHaveBeenCalled();
      await expect(store.get()).rejects.toThrow();
      await expect(store.setLastSelectedProfileId("lead")).rejects.toThrow();
      await expect(store.close()).resolves.toBeUndefined();
      expect(store["listeners"].size).toBe(0);
    } finally {
      process.off("unhandledRejection", unhandled);
      await store.close();
    }
  });

  it("commits and continues broadcasting when subscribers reject or throw", async () => {
    const store = new AutoProfileStateStore(root);
    const asyncFailure = new Error("disconnected");
    const syncFailure = new Error("closed");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const listener = vi.fn();
    store.subscribe(async () => { throw asyncFailure; });
    store.subscribe(() => { throw syncFailure; });
    store.subscribe(listener);
    try {
      await expect(store.setLastSelectedProfileId("lead")).resolves.toEqual({ lastSelectedProfileId: "lead" });
      await expect(store.setLastSelectedProfileId("reviewer")).resolves.toEqual({ lastSelectedProfileId: "reviewer" });
      expect(JSON.parse(await readFile(store.filePath, "utf8"))).toEqual({ lastSelectedProfileId: "reviewer" });
      expect(listener.mock.calls).toEqual([[{ lastSelectedProfileId: "lead" }], [{ lastSelectedProfileId: "reviewer" }]]);
      expect(log).toHaveBeenCalledWith("auto-profile: state subscription push failed", asyncFailure);
      expect(log).toHaveBeenCalledWith("auto-profile: state subscription push failed", syncFailure);
      expect(log).toHaveBeenCalledTimes(4);
    } finally {
      await store.close();
    }
  });

  it("closes and clears listeners after a pending write fails", async () => {
    const store = new AutoProfileStateStore(root);
    await store.get();
    const listener = vi.fn();
    store.subscribe(listener);
    await writeFile(join(root, "plugin-data"), "not a directory");
    await expect(store.setLastSelectedProfileId("lead")).rejects.toThrow();
    await expect(store.close()).resolves.toBeUndefined();
    expect(store["listeners"].size).toBe(0);
    expect(listener).not.toHaveBeenCalled();
  });
});
