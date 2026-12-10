import { usePaseo } from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { parseAgentProfiles } from "../shared/profiles";

const profilesKey = ["auto-profile", "host-profiles"] as const;

export function useHostProfiles() {
  const paseo = usePaseo();
  const queryClient = useQueryClient();
  const profiles = useQuery({
    queryKey: profilesKey,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
    queryFn: async () => parseAgentProfiles((await paseo.config.get()).config.agentProfiles),
  });

  useEffect(() => {
    let active = true;
    function logSubscriptionError(error: unknown) {
      if (active) console.error("auto-profile: config subscription failed", error);
    }
    const observation = paseo.observeEvents(["status.daemon_config_changed"]);
    const unsubscribe = observation.subscribe({
      snapshot() {},
      update() {
        if (active) void queryClient.invalidateQueries({ queryKey: profilesKey });
      },
      error: logSubscriptionError,
    });
    void observation.ready.catch(logSubscriptionError);
    return () => {
      active = false;
      unsubscribe();
      void observation.release().catch((error: unknown) => console.error("auto-profile: config subscription release failed", error));
    };
  }, [paseo, queryClient]);

  return profiles;
}
