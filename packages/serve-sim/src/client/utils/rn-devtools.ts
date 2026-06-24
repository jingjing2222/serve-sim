export interface ReactNativeDevtoolsTarget {
  id: string;
  title: string;
  description?: string;
  appId?: string;
  type: string;
  deviceName?: string;
  webSocketDebuggerUrl: string;
  devtoolsFrontendUrl: string;
  reactNative?: {
    logicalDeviceId?: string;
    capabilities?: Record<string, unknown>;
  };
}

export interface ReactNativeDevtoolsResponse {
  metroUrl?: string;
  targets: ReactNativeDevtoolsTarget[];
  error?: string;
}

type LocationLike = Pick<Location, "host" | "protocol">;

export function proxyReactNativeDevtoolsTargetForBrowser(
  target: ReactNativeDevtoolsTarget,
  location: LocationLike,
): ReactNativeDevtoolsTarget {
  let debuggerUrl: URL;
  try {
    debuggerUrl = new URL(target.webSocketDebuggerUrl);
  } catch {
    return target;
  }

  const wsPath = `${debuggerUrl.pathname}${debuggerUrl.search}`;
  const wsProtocol = location.protocol === "https:" ? "wss:" : "ws:";
  const wsParamName = location.protocol === "https:" ? "wss" : "ws";
  const wsParamValue = `${location.host}${wsPath}`;
  let devtoolsFrontendUrl = target.devtoolsFrontendUrl;

  try {
    const frontendUrl = new URL(target.devtoolsFrontendUrl, `${location.protocol}//${location.host}`);
    frontendUrl.searchParams.delete("ws");
    frontendUrl.searchParams.delete("wss");
    frontendUrl.searchParams.set(wsParamName, wsParamValue);
    devtoolsFrontendUrl = `${frontendUrl.pathname}${frontendUrl.search}${frontendUrl.hash}`;
  } catch {}

  return {
    ...target,
    webSocketDebuggerUrl: `${wsProtocol}//${location.host}${wsPath}`,
    devtoolsFrontendUrl,
  };
}
