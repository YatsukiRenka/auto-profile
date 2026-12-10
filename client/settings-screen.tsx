import { useSettings, useTranslation, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsRow, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { LAST_SELECTED_PROFILE_ID } from "../shared/constants";
import { defaultsSettings } from "../shared/settings";
import { useHostProfiles } from "./use-host-profiles";
import { usePluginState } from "./use-plugin-state";
import { messages } from "./translations";

export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const { t } = useTranslation(messages);
  const settings = useSettings(defaultsSettings);
  const profiles = useHostProfiles();
  const state = usePluginState();
  const error = settings.status === "error" || settings.status === "invalid"
    ? settings.error : profiles.error?.message ?? state.error?.message;
  if (error) return <SettingsRow label={t("settings.loadError")} error={error} />;
  if (settings.status !== "ready" || !profiles.data || !state.data) {
    return <SettingsRow label={t("settings.loading")} />;
  }

  const { enabled, defaultProfileId } = settings.values;
  const rememberedId = state.data.lastSelectedProfileId;
  const remembered = profiles.data.find((profile) => profile.id === rememberedId);
  const deleted = defaultProfileId !== LAST_SELECTED_PROFILE_ID &&
    !profiles.data.some((profile) => profile.id === defaultProfileId);
  const options = [
    { value: LAST_SELECTED_PROFILE_ID, label: t("settings.lastSelectedProfile") },
    ...profiles.data.map((profile) => ({ value: profile.id, label: profile.name })),
    ...(deleted ? [{ value: defaultProfileId, label: t("profileDeleted") }] : []),
  ];

  return (
    <View style={{ gap: layout.compact ? 16 : 24, backgroundColor: theme.colors.surface0 }}>
      <SettingsSection title={t("settings.title")}>
        <SettingsCard>
          <SettingsSwitch
            label={t("settings.enabledLabel")}
            hint={t("settings.enabledHint")}
            value={enabled}
            disabled={settings.saving}
            onValueChange={(value) => { void settings.save({ ...settings.values, enabled: value }, settings.revision); }}
          />
          <SettingsSelect
            label={t("settings.defaultProfile")}
            hint={deleted ? t("settings.deletedDefaultHint") : remembered ? t("settings.rememberedProfileHint", { name: remembered.name }) : t("settings.noRememberedProfile")}
            value={defaultProfileId}
            options={options}
            disabled={!enabled || settings.saving}
            onValueChange={(value) => { void settings.save({ ...settings.values, defaultProfileId: value }, settings.revision); }}
          />
          <SettingsRow label={t("settings.lastSelectedProfile")} hint={rememberedId && !remembered ? t("settings.rememberedProfileDeleted") : undefined}>
            <Text style={{ color: theme.colors.foreground }}>{remembered?.name ?? t("settings.noRecord")}</Text>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      {settings.saveError ? <SettingsRow label={t("settings.saveError")} error={settings.saveError} /> : null}
    </View>
  );
}
