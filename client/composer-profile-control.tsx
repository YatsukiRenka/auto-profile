import { useComposer, useRpc, useSettings, useTranslation, type PluginComposer } from "@getpaseo/plugin/client";
import { Select, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import {
  METADATA_DRAFT_KEY, METADATA_PROFILE_ID_KEY, METADATA_PROFILE_NAME_KEY,
  METADATA_SOURCE_KEY, NONE_PROFILE_ID, type ProfileSource,
} from "../shared/constants";
import { doesConfigMatchProfile, profileSummary, resolveDefaultProfile, type AgentProfile } from "../shared/profiles";
import { setLastSelectedRpc } from "../shared/rpc";
import { defaultsSettings } from "../shared/settings";
import { useHostProfiles } from "./use-host-profiles";
import { usePluginState } from "./use-plugin-state";
import { messages } from "./translations";

interface ComposerWork {
  latest: PluginComposer;
  busy: boolean;
  pendingProfileId: string | null;
  failedMetadata: PluginComposer["agent"]["metadata"] | null;
  listeners: Set<() => void>;
}

// Inline and overflow instances share the rendered draft metadata.
const workByMetadata = new WeakMap<PluginComposer["agent"]["metadata"], ComposerWork>();

function getWork(composer: PluginComposer, previous: ComposerWork | null): ComposerWork {
  const metadata = composer.agent.metadata;
  let work = workByMetadata.get(metadata) ?? previous;
  if (!work) {
    work = { latest: composer, busy: false, pendingProfileId: null, failedMetadata: null, listeners: new Set() };
  }
  const priorMetadata = work.latest.agent.metadata;
  if ((priorMetadata[METADATA_DRAFT_KEY] === true && metadata[METADATA_DRAFT_KEY] !== true)
    || (priorMetadata[METADATA_PROFILE_ID_KEY] != null && metadata[METADATA_PROFILE_ID_KEY] == null)) {
    work.pendingProfileId = null;
  }
  workByMetadata.set(metadata, work);
  work.latest = composer;
  return work;
}

function setBusy(work: ComposerWork, busy: boolean): void {
  work.busy = busy;
  for (const listener of work.listeners) listener();
}

function composerMatches(composer: PluginComposer, profile: AgentProfile): boolean {
  return doesConfigMatchProfile({
    provider: composer.agent.provider, model: composer.agent.model,
    modeId: composer.agent.mode, thinkingOptionId: composer.agent.thinking,
  }, profile);
}

async function applyProfile(work: ComposerWork, profile: AgentProfile, source: ProfileSource): Promise<void> {
  work.pendingProfileId = profile.id;
  const providerChanged = work.latest.agent.provider !== profile.provider;
  if (providerChanged) await work.latest.setProvider(profile.provider);
  if (profile.model?.trim() && (providerChanged || work.latest.agent.model !== profile.model)) {
    await work.latest.setModel(profile.model);
  }
  if (profile.modeId?.trim() && (providerChanged || work.latest.agent.mode !== profile.modeId)) {
    await work.latest.setMode(profile.modeId);
  }
  if (profile.thinkingOptionId?.trim() && (providerChanged || work.latest.agent.thinking !== profile.thinkingOptionId)) {
    await work.latest.setThinking(profile.thinkingOptionId);
  }
  if (profile.options && Object.keys(profile.options).length > 0) {
    const options = z.record(z.string(), z.json()).parse(profile.options);
    const changed = Object.entries(options).some(
      ([key, value]) => JSON.stringify(work.latest.agent.options[key]) !== JSON.stringify(value),
    );
    if (providerChanged || changed) await work.latest.setOptions(options);
  }
  await work.latest.setMetadata({
    [METADATA_PROFILE_ID_KEY]: profile.id,
    [METADATA_PROFILE_NAME_KEY]: profile.name,
    [METADATA_SOURCE_KEY]: source,
  });
}

const noProfile = {
  [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID,
  [METADATA_PROFILE_NAME_KEY]: null,
  [METADATA_SOURCE_KEY]: "none",
};

async function clearProfile(work: ComposerWork): Promise<void> {
  work.pendingProfileId = NONE_PROFILE_ID;
  await work.latest.setMetadata(noProfile);
}

export function ComposerProfileControl() {
  const { t } = useTranslation(messages);
  const composer = useComposer();
  const workRef = useRef<ComposerWork | null>(null);
  const work = getWork(composer, workRef.current);
  workRef.current = work;
  const busy = useSyncExternalStore(
    (listener) => { work.listeners.add(listener); return () => { work.listeners.delete(listener); }; },
    () => work.busy,
  );
  const settings = useSettings(defaultsSettings);
  const profiles = useHostProfiles();
  const state = usePluginState();
  const setLastSelected = useRpc(setLastSelectedRpc);
  const toast = useToast();
  const [effectError, setEffectError] = useState<Error | null>(null);
  const isDraft = composer.context === "draft" || composer.context === "new-workspace";
  const savedId = composer.agent.metadata[METADATA_PROFILE_ID_KEY];
  const savedName = composer.agent.metadata[METADATA_PROFILE_NAME_KEY];
  const draftMarker = composer.agent.metadata[METADATA_DRAFT_KEY];
  const active = profiles.data?.find((profile) => profile.id === savedId);

  useEffect(() => {
    if (!isDraft || work.busy || work.pendingProfileId !== null || work.failedMetadata === composer.agent.metadata) return;
    const needsStamp = draftMarker !== true;
    const needsProfile = savedId == null && settings.status === "ready" && !!profiles.data && !!state.data && !profiles.error && !state.error;
    if (!needsStamp && !needsProfile) return;
    async function initialize() {
      if (needsStamp) {
        await work.latest.setMetadata({ [METADATA_DRAFT_KEY]: true });
      }
      if (work.latest.agent.metadata[METADATA_PROFILE_ID_KEY] != null) return;
      if (settings.status !== "ready" || !profiles.data || !state.data || profiles.error || state.error) return;
      const profile = settings.values.enabled
        ? resolveDefaultProfile(profiles.data, settings.values.defaultProfileId, state.data.lastSelectedProfileId)
        : null;
      if (!profile) {
        await clearProfile(work);
        return;
      }
      try {
        await applyProfile(work, profile, "default");
      } catch (error) {
        await clearProfile(work);
        throw error;
      }
    }
    setBusy(work, true);
    void initialize().then(() => {
      work.failedMetadata = null;
      setEffectError(null);
    }).catch((error: unknown) => {
      work.pendingProfileId = null;
      work.failedMetadata = work.latest.agent.metadata;
      const failure = error instanceof Error ? error : new Error(String(error));
      setEffectError(failure);
      toast.error(failure.message);
    }).finally(() => setBusy(work, false));
  }, [isDraft, work, busy, draftMarker, savedId, composer.agent.metadata, settings.status, settings.status === "ready" ? settings.values : null, profiles.data, profiles.error, state.data, state.error]);

  useEffect(() => {
    if (!isDraft || work.busy || work.failedMetadata === composer.agent.metadata) return;
    if (work.pendingProfileId !== null) {
      if (savedId !== work.pendingProfileId) return;
      if (work.pendingProfileId !== NONE_PROFILE_ID && (!active || !composerMatches(composer, active))) return;
      work.pendingProfileId = null;
    }
    if (!active || composerMatches(composer, active)) return;
    setBusy(work, true);
    void clearProfile(work).catch((error: unknown) => {
      work.pendingProfileId = null;
      work.failedMetadata = work.latest.agent.metadata;
      const failure = error instanceof Error ? error : new Error(String(error));
      setEffectError(failure);
      toast.error(failure.message);
    }).finally(() => setBusy(work, false));
  }, [isDraft, composer, active, savedId, busy, work]);

  const options = [
    { value: NONE_PROFILE_ID, label: t("composer.noProfile"), description: t("composer.noProfileDescription") },
    ...(profiles.data ?? []).map((profile) => ({ value: profile.id, label: profile.name, description: profileSummary(profile) })),
  ];
  const fallback = typeof savedId === "string" && savedId !== NONE_PROFILE_ID && !active;
  if (fallback) options.push({
    value: savedId, label: typeof savedName === "string" ? savedName : t("composer.noProfile"), description: t("profileDeleted"),
  });

  return (
    <Select
      title={effectError ? t("composer.errorTitle", { message: effectError.message }) : t("composer.title")}
      icon="UserCog"
      value={typeof savedId === "string" ? savedId : NONE_PROFILE_ID}
      options={options}
      disabled={!isDraft || busy || !!profiles.error || !profiles.data}
      onValueChange={async ({ value }) => {
        if (!isDraft || work.busy) return;
        work.pendingProfileId = null;
        work.failedMetadata = null;
        setBusy(work, true);
        try {
          if (value === NONE_PROFILE_ID) {
            await clearProfile(work);
            setEffectError(null);
            return;
          }
          const profile = profiles.data?.find((candidate) => candidate.id === value);
          if (!profile) throw new Error(t("composer.deletedProfileError"));
          await applyProfile(work, profile, "manual");
          await setLastSelected({ profileId: profile.id });
          setEffectError(null);
        } catch (error) {
          work.pendingProfileId = null;
          throw error;
        } finally {
          setBusy(work, false);
        }
      }}
    />
  );
}
