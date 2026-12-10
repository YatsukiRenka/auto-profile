import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ComposerProfileControl } from "./client/composer-profile-control";
import { ComposerProfilePill } from "./client/composer-profile-pill";
import { SettingsScreen } from "./client/settings-screen";
import { commandKeywords, messages } from "./client/translations";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addComposerItem({ id: "profile", Component: ComposerProfileControl }),
    client.addSettingsScreen({ id: "defaults", title: messages.message("settings.title"), icon: "UserCog", Component: SettingsScreen }),
    client.addCommandCenterItem({
      id: "open-settings",
      title: messages.message("command.openSettings"),
      icon: "UserCog",
      context: "global",
      keywords: commandKeywords,
      onSelect: ({ openSettings }) => openSettings("defaults"),
    }),
  ];
  if (client.addComposerPillItem) {
    removers.push(client.addComposerPillItem({
      id: "active-profile", title: messages.message("composer.title"), Component: ComposerProfilePill,
    }));
  }
  return () => { for (const remove of removers.reverse()) remove(); };
}
