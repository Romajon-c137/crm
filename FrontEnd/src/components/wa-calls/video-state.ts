/** State reported by AstraCalls. Never infer it from the requested call mode. */
export type VideoState = {
  kind: "upgrade-request" | "state";
  peerVideo: boolean;
  localVideo: boolean;
  upgradeIncoming: boolean;
  upgradeOutgoing: boolean;
  peerOrientation?: number;
};

export function nextVideoAction(
  call: { video: boolean; direction: string; status: string; videoState?: VideoState | null },
  senderReady: boolean,
): "request" | "accept" | undefined {
  if (!call.video || call.status !== "connected" || !senderReady || !call.videoState)
    return undefined;
  const state = call.videoState;
  if (state.localVideo) return undefined;
  // Only a call deliberately started/answered as video can accept an upgrade.
  if (state.upgradeIncoming) return "accept";
  if (call.direction === "outbound" && !state.upgradeOutgoing) return "request";
  return undefined;
}
