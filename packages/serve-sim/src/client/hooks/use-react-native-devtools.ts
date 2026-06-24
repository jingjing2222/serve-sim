import { useCallback, useEffect, useState } from "react";
import {
  proxyReactNativeDevtoolsTargetForBrowser,
  type ReactNativeDevtoolsResponse,
  type ReactNativeDevtoolsTarget,
} from "../utils/rn-devtools";

function endpointWithContext(
  endpoint: string,
  bundleId: string | null | undefined,
  deviceName: string | null | undefined,
): string {
  if (!bundleId && !deviceName) return endpoint;
  const url = new URL(endpoint, window.location.href);
  if (bundleId) url.searchParams.set("bundleId", bundleId);
  if (deviceName) url.searchParams.set("deviceName", deviceName);
  return `${url.pathname}${url.search}`;
}

export function useReactNativeDevtools(
  endpoint: string | undefined,
  enabled: boolean,
  bundleId: string | null | undefined,
  deviceName: string | null | undefined,
) {
  const [targets, setTargets] = useState<ReactNativeDevtoolsTarget[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!endpoint) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(endpointWithContext(endpoint, bundleId, deviceName), { cache: "no-store" });
      const json = (await res.json()) as ReactNativeDevtoolsResponse;
      if (!res.ok || json.error) throw new Error(json.error || "Failed to list React Native DevTools targets");
      const location = typeof window === "undefined" ? null : window.location;
      const rawTargets = json.targets ?? [];
      setTargets(
        location
          ? rawTargets.map((target) => proxyReactNativeDevtoolsTargetForBrowser(target, location))
          : rawTargets,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start React Native DevTools");
    } finally {
      setLoading(false);
    }
  }, [bundleId, deviceName, endpoint]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    const timer = setInterval(() => void refresh(), 2500);
    return () => clearInterval(timer);
  }, [enabled, refresh]);

  return { targets, error, loading, refresh };
}
