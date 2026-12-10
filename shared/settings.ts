import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";
import { LAST_SELECTED_PROFILE_ID } from "./constants";

export const defaultsSettings = defineSettings({
  id: "defaults",
  scope: "host",
  version: 1,
  schema: z.object({
    enabled: z.boolean().default(true),
    defaultProfileId: z.string().default(LAST_SELECTED_PROFILE_ID),
  }),
});

export type DefaultsSettings = z.infer<typeof defaultsSettings.schema>;
