import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

export const AutoProfileStateSchema = z.object({
  lastSelectedProfileId: z.string().nullable(),
});

export type AutoProfileState = z.infer<typeof AutoProfileStateSchema>;

export const getStateRpc = defineRpc({
  name: "state.get",
  input: z.object({}),
  output: AutoProfileStateSchema,
});

export const setLastSelectedRpc = defineRpc({
  name: "state.set-last-selected",
  input: z.object({ profileId: z.string().nullable() }),
  output: AutoProfileStateSchema,
});

export const watchStateSubscription = defineSubscription({
  name: "state.watch",
  input: z.object({}),
  event: AutoProfileStateSchema,
});
