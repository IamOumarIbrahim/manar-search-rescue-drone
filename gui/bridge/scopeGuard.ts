import path from "node:path";

export interface ScopeConfig {
  authorizedCgo3Hosts: string[];
  authorizedRtspHosts: string[];
  manarCoreRoot: string;
  hardwareProfile: {
    droneModel: string;
    sr24FccId: string;
  };
}

export function createDefaultScope(manarCoreRoot: string): ScopeConfig {
  return {
    authorizedCgo3Hosts: ["192.168.42.1", "127.0.0.1", "localhost"],
    authorizedRtspHosts: ["192.168.42.1", "127.0.0.1", "localhost"],
    manarCoreRoot: path.resolve(manarCoreRoot),
    hardwareProfile: {
      droneModel: "TYPHOON Q500 4K",
      sr24FccId: "2ACS5-SR24",
    },
  };
}

export function assertAuthorizedCgo3Host(host: string, scope: ScopeConfig): string {
  const cleaned = host.trim().replace(/^https?:\/\//i, "").split("/")[0] ?? "";
  const hostname = cleaned.split(":")[0] ?? "";
  if (!scope.authorizedCgo3Hosts.includes(hostname)) {
    throw new Error(
      `Scope Gate Blocked (reverse-skill): host '${hostname}' is outside authorized CGO3 scope [${scope.authorizedCgo3Hosts.join(", ")}]`,
    );
  }
  return cleaned;
}

export function assertAuthorizedRtspUrl(rtspUrl: string, scope: ScopeConfig): string {
  let parsed: URL;
  try {
    parsed = new URL(rtspUrl);
  } catch {
    throw new Error(`Scope Gate Blocked: invalid RTSP URL '${rtspUrl}'`);
  }
  if (parsed.protocol !== "rtsp:") {
    throw new Error(`Scope Gate Blocked: expected rtsp:// protocol, got '${parsed.protocol}'`);
  }
  if (!scope.authorizedRtspHosts.includes(parsed.hostname)) {
    throw new Error(
      `Scope Gate Blocked: RTSP host '${parsed.hostname}' is outside authorized scope [${scope.authorizedRtspHosts.join(", ")}]`,
    );
  }
  return parsed.toString();
}
