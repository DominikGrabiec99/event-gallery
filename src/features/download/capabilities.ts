/** Jak zapisać pliki: arkusz udostępniania, pojedyncze linki albo ZIP. */
export type DownloadMode = "share" | "anchor" | "zip";

export type DownloadEnv = {
  canShare?: (data: ShareData) => boolean;
  matchMedia(query: string): boolean;
  userAgentDataMobile?: boolean;
};

export function detectDownloadMode(env: DownloadEnv): DownloadMode {
  const mobile =
    env.userAgentDataMobile === true ||
    (env.matchMedia("(pointer: coarse)") &&
      !env.matchMedia("(any-pointer: fine)"));
  if (!mobile) return "zip";
  const probe = new File([new Uint8Array(1)], "probe.jpg", {
    type: "image/jpeg",
  });
  try {
    return env.canShare?.({ files: [probe] }) ? "share" : "anchor";
  } catch {
    return "anchor";
  }
}

/** Tylko w przeglądarce (po akcji gościa). */
export function currentDownloadMode(): DownloadMode {
  return detectDownloadMode({
    canShare:
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function"
        ? (data) => navigator.canShare(data)
        : undefined,
    matchMedia: (query) => window.matchMedia(query).matches,
    userAgentDataMobile: navigator.userAgentData?.mobile,
  });
}
