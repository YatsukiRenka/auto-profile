import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { getStateRpc, watchStateSubscription } from "../shared/rpc";

const stateKey = ["auto-profile", "state"] as const;

export function usePluginState() {
  const getState = useRpc(getStateRpc);
  const queryClient = useQueryClient();
  const eventVersion = useRef(0);
  const state = useQuery({
    queryKey: stateKey,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const version = eventVersion.current;
      const result = await getState({});
      return version === eventVersion.current
        ? result
        : queryClient.getQueryData<typeof result>(stateKey) ?? result;
    },
  });
  const subscription = useSubscription(watchStateSubscription, {}, (next) => {
    eventVersion.current += 1;
    queryClient.setQueryData(stateKey, next);
  });
  const subscriptionError = subscription.status === "error" ? subscription.error : null;
  useEffect(() => {
    if (subscription.status === "error") console.error("auto-profile: state subscription failed", subscriptionError);
    else if (subscription.status === "closed") console.error("auto-profile: state subscription closed");
    else return;
    void queryClient.invalidateQueries({ queryKey: stateKey });
  }, [queryClient, subscription.status, subscriptionError]);
  return state;
}
