import type { ReactNode } from "react";
import { PluginTranslationProvider, PluginTranslationRuntime } from "@getpaseo/plugin/client/host";

export function createLocale(initial = "en") {
  let locale = initial;
  const listeners = new Set<() => void>();
  const runtime = new PluginTranslationRuntime({
    getLocale: () => locale,
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  });
  return {
    runtime,
    setLocale(next: string) { locale = next; for (const listener of listeners) listener(); },
    wrap(children: ReactNode) { return <PluginTranslationProvider runtime={runtime}>{children}</PluginTranslationProvider>; },
  };
}
