import { useComposer, useRpc, useSettings, useTranslation, type PluginComposer } from "@getpaseo/plugin/client";
import { Select, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { z } from "zod";
import {
  LAST_SELECTED_PROFILE_ID, METADATA_DRAFT_KEY, METADATA_PROFILE_ID_KEY, METADATA_PROFILE_NAME_KEY,
  METADATA_SOURCE_KEY, NONE_PROFILE_ID, type ProfileSource,
} from "../shared/constants";
import { doesConfigMatchProfile, profileSummary, resolveDefaultProfile, type AgentProfile } from "../shared/profiles";
import { setLastSelectedRpc } from "../shared/rpc";
import { defaultsSettings } from "../shared/settings";
import { useHostProfiles } from "./use-host-profiles";
import { usePluginState } from "./use-plugin-state";
import { messages } from "./translations";

type Agent = PluginComposer["agent"];

interface ComposerWork {
  latest: PluginComposer;
  busy: boolean;
  revision: number;
  stamped?: boolean;
  pendingProfileId: string | null;
  confirmedProfileId: string | null;
  lockedAgent: Agent | null;
  providerFailures: number;
  retryAt?: number;
  failedMetadata: Agent["metadata"] | null;
  listeners: Set<() => void>;
}

const settleMs = 100;
const providerRetryMs = [250, 750];

// Inline and overflow share work. After unmount only a confirmed form snapshot can remain.
const workByMetadata = new WeakMap<Agent["metadata"], ComposerWork | Agent>();

function isModelEdit(previous: Agent, current: Agent): boolean {
  // Cloned metadata or options cannot establish continuity across mounts.
  return previous.metadata === current.metadata && previous.options === current.options
    && previous.provider === current.provider && previous.mode === current.mode && previous.thinking === current.thinking
    && !!current.model?.trim() && previous.model !== current.model;
}

function getWork(composer: PluginComposer, previous: ComposerWork | null): ComposerWork {
  const metadata = composer.agent.metadata;
  const shared = workByMetadata.get(metadata);
  let work = shared && "latest" in shared && shared.latest.agent.metadata === metadata ? shared : previous;
  const prior = work?.latest.agent.metadata;
  if (!work || work.latest.context !== composer.context
    || (prior?.[METADATA_DRAFT_KEY] === true && metadata[METADATA_DRAFT_KEY] !== true)
    || (prior?.[METADATA_PROFILE_ID_KEY] != null && metadata[METADATA_PROFILE_ID_KEY] == null)) {
    const savedId = metadata[METADATA_PROFILE_ID_KEY];
    const edited = composer.context === "new-workspace" && shared && "model" in shared && isModelEdit(shared, composer.agent);
    work = {
      latest: composer, busy: false, revision: 0, pendingProfileId: null,
      confirmedProfileId: edited && typeof savedId === "string" ? savedId : null,
      lockedAgent: null, providerFailures: 0, failedMetadata: null, listeners: new Set(),
    };
  }
  workByMetadata.set(metadata, work);
  work.latest = composer;
  return work;
}

function isCreationLock(error: unknown): boolean {
  return (error instanceof Error ? error.message : error) === "The composer is locked while the agent is being created.";
}

// A reset or navigation can detach both controls in the middle of a command sequence.
function currentDraft(work: ComposerWork) {
  return work.listeners.size && work.latest.context !== "agent" ? work.latest : null;
}

async function writeDraft(work: ComposerWork, write: (draft: PluginComposer) => Promise<void>) {
  const draft = currentDraft(work);
  if (!draft) return;
  try {
    await write(draft);
  } catch (error) {
    // A newer, unlocked snapshot may already have arrived while this command was pending.
    if (isCreationLock(error)) work.lockedAgent = draft.agent;
    throw error;
  }
}

function setBusy(work: ComposerWork, busy: boolean): void {
  work.busy = busy;
  // React can batch the start and finish of a failed command into one render.
  work.revision++;
  for (const listener of work.listeners) listener();
}

function composerMatches(composer: PluginComposer, profile: AgentProfile): boolean {
  return doesConfigMatchProfile({
    provider: composer.agent.provider, model: composer.agent.model,
    modeId: composer.agent.mode, thinkingOptionId: composer.agent.thinking,
  }, profile);
}

function optionsDiffer(composer: PluginComposer, profile: AgentProfile): boolean {
  return Object.entries(profile.options ?? {}).some(
    ([key, value]) => JSON.stringify(composer.agent.options[key]) !== JSON.stringify(value),
  );
}

async function applyProfile(work: ComposerWork, profile: AgentProfile, source: ProfileSource): Promise<void> {
  work.pendingProfileId = profile.id;
  const { provider, model, modeId, thinkingOptionId, options } = profile;
  const providerChanged = work.latest.agent.provider !== provider;
  if (providerChanged) await writeDraft(work, (draft) => draft.setProvider(provider));
  let modelChanged = providerChanged;
  if (model?.trim() && (providerChanged || work.latest.agent.model !== model)) {
    await writeDraft(work, (draft) => draft.setModel(model));
    modelChanged = true;
  }
  if (modeId?.trim() && (providerChanged || work.latest.agent.mode !== modeId)) {
    await writeDraft(work, (draft) => draft.setMode(modeId));
  }
  // Paseo recomputes thinking when a model changes, before the next React snapshot.
  if (thinkingOptionId?.trim() && (modelChanged || work.latest.agent.thinking !== thinkingOptionId)) {
    await writeDraft(work, (draft) => draft.setThinking(thinkingOptionId));
  }
  if (options && Object.keys(options).length && (providerChanged || optionsDiffer(work.latest, profile))) {
    await writeDraft(work, (draft) => draft.setOptions(z.record(z.string(), z.json()).parse(options)));
  }
  const metadata = work.latest.agent.metadata;
  if (metadata[METADATA_PROFILE_ID_KEY] === profile.id && metadata[METADATA_PROFILE_NAME_KEY] === profile.name
    && metadata[METADATA_SOURCE_KEY] === source) return;
  await writeDraft(work, (draft) => draft.setMetadata({
    [METADATA_PROFILE_ID_KEY]: profile.id,
    [METADATA_PROFILE_NAME_KEY]: profile.name,
    [METADATA_SOURCE_KEY]: source,
  }));
}

const noProfile = {
  [METADATA_PROFILE_ID_KEY]: NONE_PROFILE_ID,
  [METADATA_PROFILE_NAME_KEY]: null,
  [METADATA_SOURCE_KEY]: "none",
};

async function clearProfile(work: ComposerWork): Promise<void> {
  work.pendingProfileId = NONE_PROFILE_ID;
  await writeDraft(work, (draft) => draft.setMetadata(noProfile));
}

export function ComposerProfileControl() {
  const { t } = useTranslation(messages);
  const composer = useComposer();
  const workRef = useRef<ComposerWork | null>(null);
  const work = getWork(composer, workRef.current);
  workRef.current = work;
  const subscribe = useCallback((listener: () => void) => {
    work.listeners.add(listener);
    return () => {
      work.listeners.delete(listener);
      const { agent, context } = work.latest;
      if (work.listeners.size || workByMetadata.get(agent.metadata) !== work) return;
      if (context === "new-workspace" && !work.busy && !work.lockedAgent && !work.failedMetadata
        && work.pendingProfileId === null && work.confirmedProfileId !== null
        && work.confirmedProfileId === agent.metadata[METADATA_PROFILE_ID_KEY]) {
        workByMetadata.set(agent.metadata, agent);
      } else {
        workByMetadata.delete(agent.metadata);
      }
    };
  }, [work]);
  const revision = useSyncExternalStore(subscribe, () => work.revision);
  const settings = useSettings(defaultsSettings);
  const profiles = useHostProfiles();
  const state = usePluginState();
  const setLastSelected = useRpc(setLastSelectedRpc);
  const toast = useToast();
  const [effectError, setEffectError] = useState<Error | null>(null);
  const isDraft = composer.context === "draft" || composer.context === "new-workspace";
  const newWorkspace = composer.context === "new-workspace";
  const savedId = composer.agent.metadata[METADATA_PROFILE_ID_KEY];
  const savedName = composer.agent.metadata[METADATA_PROFILE_NAME_KEY];
  const savedSource = composer.agent.metadata[METADATA_SOURCE_KEY];
  const draftMarker = composer.agent.metadata[METADATA_DRAFT_KEY];
  const active = profiles.data?.find((profile) => profile.id === savedId);

  const defaults = settings.status === "ready" ? settings.values : null;
  const waitingForLast = defaults?.enabled && defaults.defaultProfileId === LAST_SELECTED_PROFILE_ID && (!state.data || state.error);
  // undefined means still loading. Only a resolved null is a no-profile decision.
  const defaultProfile = !defaults || !profiles.data || profiles.error || waitingForLast ? undefined
    : defaults.enabled ? resolveDefaultProfile(profiles.data, defaults.defaultProfileId, state.data?.lastSelectedProfileId ?? null) : null;

  useEffect(() => {
    if (!isDraft || work.busy || work.failedMetadata === composer.agent.metadata || work.lockedAgent === composer.agent) return;
    const matches = active && composerMatches(composer, active);
    if (work.pendingProfileId !== null) {
      if (savedId !== work.pendingProfileId || (savedId !== NONE_PROFILE_ID && !matches)) return;
      work.pendingProfileId = null;
    }

    // New workspace reuses draft metadata but mounts a fresh, asynchronously restored form.
    // In regular drafts the user may have edited the model while the control was unmounted.
    if (savedId !== work.confirmedProfileId) work.confirmedProfileId = null;
    const confirmed = active && work.confirmedProfileId === active.id;
    if (matches) work.confirmedProfileId = active.id;
    const restore = newWorkspace && active && !confirmed
      && (savedSource === "manual" || (savedSource === "default" && defaultProfile?.id === active.id))
      && (!matches || optionsDiffer(composer, active));
    const canInvalidate = !newWorkspace || (savedSource === "default" ? defaultProfile !== undefined : confirmed);
    const invalidate = active && !matches && !restore && canInvalidate;
    const target = savedId == null ? defaultProfile : restore ? active : invalidate ? null : undefined;
    const needsStamp = draftMarker !== true;
    if (needsStamp ? work.stamped : target === undefined) return;

    const locked = work.lockedAgent;
    const failures = work.providerFailures;
    let delay = 0;
    if (!needsStamp && newWorkspace && target && composer.agent.provider !== target.provider) {
      // A blank provider can mean either a cold form or no saved preference.
      if (failures > providerRetryMs.length) return;
      const wait = failures ? providerRetryMs[failures - 1] : !composer.agent.provider?.trim() ? settleMs : 0;
      if (wait) {
        work.retryAt ??= Date.now() + wait;
        delay = Math.max(0, work.retryAt - Date.now());
      }
    }

    async function syncDraft() {
      if (needsStamp) {
        await writeDraft(work, (draft) => draft.setMetadata({ [METADATA_DRAFT_KEY]: true }));
        work.stamped = true;
        return;
      }
      if (!target) return clearProfile(work);
      try {
        await applyProfile(work, target, restore && savedSource === "manual" ? "manual" : "default");
        work.providerFailures = 0;
      } catch (error) {
        if (isCreationLock(error)) throw error;
        if (newWorkspace && error instanceof Error && error.message === `Unknown or unavailable provider: ${target.provider}`
          && ++work.providerFailures <= providerRetryMs.length) {
          work.pendingProfileId = null;
          return;
        }
        if (savedId == null) {
          try { await clearProfile(work); }
          catch (clearError) { if (!isCreationLock(clearError)) throw clearError; }
        }
        throw error;
      }
    }

    async function run() {
      if (work.revision !== revision || !currentDraft(work) || work.latest.agent !== composer.agent) return;
      work.lockedAgent = null;
      work.retryAt = undefined;
      setBusy(work, true);
      try {
        await syncDraft();
        work.failedMetadata = null;
        setEffectError(null);
      } catch (error) {
        work.pendingProfileId = null;
        if (isCreationLock(error)) return;
        work.failedMetadata = work.latest.agent.metadata;
        const failure = error instanceof Error ? error : new Error(String(error));
        setEffectError(failure);
        toast.error(failure.message);
      } finally {
        setBusy(work, false);
      }
    }

    // Only a fresh host snapshot can resume a locked composer. Coalesce copies
    // of the cleared draft and cancel deferred work on manual changes or unmount.
    if (locked || delay) {
      const timer = setTimeout(() => void run(), locked ? settleMs : delay);
      return () => clearTimeout(timer);
    }
    void run();
  }, [isDraft, newWorkspace, work, revision, composer.agent, draftMarker, savedId, savedSource, active, defaultProfile]);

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
      disabled={!isDraft || work.busy || work.lockedAgent === composer.agent || !!profiles.error || !profiles.data}
      onValueChange={async ({ value }) => {
        if (!isDraft || work.busy || work.lockedAgent === composer.agent || !currentDraft(work)) return;
        work.lockedAgent = null;
        work.providerFailures = 0;
        work.retryAt = undefined;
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
          if (currentDraft(work)) await setLastSelected({ profileId: profile.id });
          setEffectError(null);
        } catch (error) {
          work.pendingProfileId = null;
          if (work.lockedAgent && isCreationLock(error)) return;
          throw error;
        } finally {
          setBusy(work, false);
        }
      }}
    />
  );
}
