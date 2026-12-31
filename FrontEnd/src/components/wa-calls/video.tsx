import { axiosInstance } from "@/lib/api";
import { astraPeerRotation, fillVideoFrame, fitVideoFrame, previewSize, quarterTurn, rotatedSize } from "./video-layout";
import { h264AccessUnits } from "./h264";

const codec = "avc1.42E01F";
const config: VideoEncoderConfig = {
  codec, width: 160, height: 120, framerate: 15, bitrate: 50000,
  latencyMode: "realtime", avc: { format: "annexb" },
};
const formats = [
  // WebM is the proven simultaneous WebCodecs + MediaRecorder path.
  // Chrome may advertise AVC MP4 support but fail to initialize a second
  // H264 encoder at runtime. Keep the existing MP4 fallback for Safari.
  { mime: "video/webm;codecs=vp8,opus", format: "webm" },
  { mime: "video/mp4", format: "mp4" },
] as const;
export function videoCapability() {
  const transport = typeof VideoEncoder !== "undefined" &&
    typeof VideoDecoder !== "undefined" &&
    typeof VideoFrame !== "undefined" &&
    typeof RTCPeerConnection !== "undefined" &&
    typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  const recording = typeof MediaRecorder !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function"
    ? formats.find(f => MediaRecorder.isTypeSupported(f.mime)) : undefined;
  return { transport, recording };
}
export const canVideo = () => {
  const { transport, recording } = videoCapability();
  return transport && !!recording;
};
export async function verifyVideo() {
  const { transport, recording } = videoCapability();
  if (!transport || !recording) throw new Error("video-unsupported");
  // Some Chromium builds leave a WebCodecs probe pending indefinitely.
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const [encoder, decoder] = await Promise.race([
      Promise.all([
        VideoEncoder.isConfigSupported(config),
        VideoDecoder.isConfigSupported({ codec }),
      ]),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("video-codec-timeout")), 5000);
      }),
    ]);
    if (!encoder.supported || !decoder.supported) throw new Error("video-codec");
    return recording;
  } finally {
    clearTimeout(timeout);
  }
}
export async function cameraCall(
  pc: RTCPeerConnection,
  stream: MediaStream,
  fail: () => void,
  audioContext?: AudioContext,
  remoteReady?: () => void,
  verifiedFormat?: Awaited<ReturnType<typeof verifyVideo>>,
) {
  const format = verifiedFormat ?? await verifyVideo();
  const channel = pc.createDataChannel("h264", { ordered: false, maxRetransmits: 0 });
  channel.binaryType = "arraybuffer";
  const canvas = document.createElement("canvas"), local = document.createElement("video");
  const outgoing = document.createElement("canvas");
  outgoing.width = config.width;
  outgoing.height = config.height;
  const rawPeer = document.createElement("canvas");
  const screens = { local: document.createElement("canvas"), remote: document.createElement("canvas") };
  const outCtx = outgoing.getContext("2d")!;
  const peerCtx = rawPeer.getContext("2d")!;
  const localCtx = screens.local.getContext("2d")!;
  const remoteCtx = screens.remote.getContext("2d")!;
  let peerOrientation: number | undefined;
  let decodedRotation = 0, manualQuarter = 0, lastGeometry = '';
  local.muted = true;
  local.playsInline = true;
  canvas.width = 320;
  canvas.height = 120;
  const ctx = canvas.getContext("2d")!;
  black(ctx, 0, 0, canvas.width, canvas.height);
  function black(target: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
    target.fillStyle = "#000";
    target.fillRect(x, y, w, h);
  }
  function drawFit(target: CanvasRenderingContext2D, image: CanvasImageSource, sw: number, sh: number, x: number) {
    black(target, x, 0, config.width, config.height);
    const box = fitVideoFrame(sw, sh, config.width, config.height);
    target.drawImage(image, x + box.x, box.y, box.width, box.height);
  }
  function size(surface: HTMLCanvasElement, width: number, height: number) {
    if (surface.width !== width) surface.width = width;
    if (surface.height !== height) surface.height = height;
  }
  function renderPeer() {
    const w = rawPeer.width, h = rawPeer.height;
    const rotation = astraPeerRotation(w, h, peerOrientation, decodedRotation, manualQuarter);
    const display = rotatedSize(w, h, rotation);
    const geometry = JSON.stringify([w, h, peerOrientation ?? null, decodedRotation, manualQuarter, rotation]);
    if (lastGeometry !== geometry) {
      lastGeometry = geometry;
      // Safe numeric diagnostics for device-orientation support; no call ID,
      // phone, frame contents, or recording data enter the console.
      console.info("AstraCalls: H264 remote orientation", {
        width: w, height: h, peerOrientation: peerOrientation ?? null, decodedRotation, manualQuarter, rotation,
      });
    }
    size(screens.remote, display.width, display.height);
    remoteCtx.save();
    remoteCtx.translate(screens.remote.width / 2, screens.remote.height / 2);
    remoteCtx.rotate(rotation * Math.PI / 180);
    remoteCtx.drawImage(rawPeer, -w / 2, -h / 2);
    remoteCtx.restore();
    drawFit(ctx, screens.remote, screens.remote.width, screens.remote.height, config.width);
  }
  let capture: MediaStream | undefined, mix: AudioContext | undefined;
  let encoder: VideoEncoder | undefined, decoder: VideoDecoder | undefined;
  let recorder: MediaRecorder | undefined, timer: ReturnType<typeof setInterval> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined, closeGrace: ReturnType<typeof setTimeout> | undefined;
  let mic: MediaStreamAudioSourceNode | undefined;
  const sources: MediaStreamAudioSourceNode[] = [];
  let stopped = false, started = false, remote = false, index = 0;
  let archiveFailed = false, reportedMedia = false, queued = 0;
  // Archive completeness is different from network delivery. Latch only
  // pictures actually painted into the archive during active recording.
  let recordedLocal = false, recordedRemote = false;
  let forceKey = true, waitingKey = true, synced = false, decodeTimestamp = 0;
  let lastCaptureWall = -Infinity, lastEncoderTimestamp = -1;
  let captureEpoch = 0, processorReader: ReadableStreamDefaultReader<VideoFrame> | undefined;
  let lastProcessorWall = -Infinity;
  const outgoingUnit = h264AccessUnits(), incomingUnit = h264AccessUnits();
  const stats = { encoded: 0, sent: 0, keyframes: 0, bytes: 0, decoded: 0, dropped: 0, decoderRecoveries: 0 };
  function requestKeyframe() {
    forceKey = true;
    waitingKey = true;
  }
  function stopProcessor() {
    captureEpoch++;
    const reader = processorReader;
    processorReader = undefined;
    lastProcessorWall = -Infinity;
    void reader?.cancel().catch(() => {});
  }
  function processCapture(source: CanvasImageSource, sw: number, sh: number, track: MediaStreamTrack, timestamp: number) {
    if (stopped || !sw || !sh || !encoder || encoder.state !== "configured") return;
    const now = performance.now();
    if (now - lastCaptureWall < 1000 / config.framerate! - 5) return;
    lastCaptureWall = now;
    const { width, height } = previewSize(sw, sh);
    size(screens.local, width, height);
    if (!track.enabled || track.muted || track.readyState !== "live") {
      black(localCtx, 0, 0, width, height);
      black(outCtx, 0, 0, config.width, config.height);
      black(ctx, 0, 0, config.width, config.height);
    } else {
      localCtx.drawImage(source, 0, 0, width, height);
      // Do not encrypt/broadcast letterbox padding. Keep the camera upright
      // and its aspect ratio when filling Astra's fixed 160x120 raster.
      const crop = fillVideoFrame(sw, sh, config.width, config.height);
      outCtx.drawImage(source, crop.x, crop.y, crop.width, crop.height, 0, 0, config.width, config.height);
      // Preserve the complete frame in our recording/preview, not the
      // necessarily cropped landscape transport frame.
      drawFit(ctx, source, sw, sh, 0);
      if (recorder?.state === "recording") recordedLocal = true;
    }
    if (channel.readyState !== "open" || encoder.encodeQueueSize >= 2) return;
    const ts = Math.max(lastEncoderTimestamp + Math.round(1000000 / config.framerate!), Math.round(timestamp));
    lastEncoderTimestamp = ts;
    const frame = new VideoFrame(outgoing, { timestamp: ts });
    const keyFrame = forceKey || stats.encoded % 15 === 0;
    try {
      encoder.encode(frame, { keyFrame });
      stats.encoded++;
      if (keyFrame) forceKey = false;
    } catch { report(); } finally { frame.close(); }
  }
  function startProcessor(track: MediaStreamTrack) {
    stopProcessor();
    // Chromium's Astra widget takes camera frames from this API. Retain the
    // video-element fallback for Safari and platforms where it is unavailable.
    const Processor = (window as Window & {
      MediaStreamTrackProcessor?: new (options: { track: MediaStreamTrack }) => { readable: ReadableStream<VideoFrame> };
    }).MediaStreamTrackProcessor;
    if (!Processor || stopped) return;
    let reader: ReadableStreamDefaultReader<VideoFrame>;
    try { reader = new Processor({ track }).readable.getReader(); }
    catch { return; }
    processorReader = reader;
    const token = captureEpoch;
    void (async () => {
      try {
        while (!stopped && token === captureEpoch) {
          const { done, value: frame } = await reader.read();
          if (done || !frame) break;
          try {
            if (stopped || token !== captureEpoch) break;
            lastProcessorWall = performance.now();
            processCapture(frame, frame.displayWidth, frame.displayHeight, track, frame.timestamp);
          } finally { frame.close(); }
        }
      } catch {
        // A platform may expose the API but not support this particular track.
        // The existing video-element sampler continues using the same camera.
      } finally {
        try { reader.releaseLock(); } catch {}
        if (processorReader === reader) processorReader = undefined;
      }
    })();
  }
  let sequence = Promise.resolve();
  const report = () => {
    if (reportedMedia) return;
    reportedMedia = true;
    if (!stopped) fail();
  };
  const failArchive = () => {
    archiveFailed = true;
    report();
  };
  const onTrack = (e: RTCTrackEvent) => {
    if (stopped || !mix || e.track.kind !== "audio") return;
    const source = mix.createMediaStreamSource(new MediaStream([e.track]));
    sources.push(source);
    source.connect(sink!);
  };
  let sink: MediaStreamAudioDestinationNode | undefined;
  function dispose() {
    if (timer) clearInterval(timer);
    if (timeout) clearTimeout(timeout);
    if (closeGrace) clearTimeout(closeGrace);
    stopProcessor();
    pc.removeEventListener("track", onTrack);
    channel.onmessage = null;
    channel.onopen = null;
    channel.onclose = null;
    channel.close();
    if (encoder && encoder.state !== "closed") encoder.close();
    if (decoder && decoder.state !== "closed") decoder.close();
    local.pause();
    local.srcObject = null;
    mic?.disconnect();
    for (const source of sources) source.disconnect();
    capture?.getTracks().forEach(t => t.stop());
    if (mix && mix !== audioContext && mix.state !== "closed") void mix.close().catch(() => {});
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    stopProcessor();
    if (started) console.info("AstraCalls: H264 call media summary", { ...stats, transport: "160x120" });
    if (timer) clearInterval(timer);
    if (timeout) clearTimeout(timeout);
    if (closeGrace) clearTimeout(closeGrace);
    // Keep the recording stream alive until MediaRecorder emits its final data.
    if (recorder && recorder.state !== "inactive") {
      try { recorder.stop(); } catch { archiveFailed = true; dispose(); }
    } else dispose();
  }
  function microphone(track: MediaStreamTrack) {
    if (!mix || !sink || stopped) return;
    mic?.disconnect();
    mic = mix.createMediaStreamSource(new MediaStream([track]));
    mic.connect(sink);
  }
  async function camera(track: MediaStreamTrack) {
    if (stopped) return;
    local.srcObject = new MediaStream([track]);
    await local.play();
    if (encoder?.state === "configured") {
      startProcessor(track);
      requestKeyframe();
    }
  }
  try {
    await camera(stream.getVideoTracks()[0]);
    capture = canvas.captureStream(15);
    mix = audioContext ?? new AudioContext();
    sink = mix.createMediaStreamDestination();
    microphone(stream.getAudioTracks()[0]);
    pc.addEventListener("track", onTrack);
    capture.addTrack(sink.stream.getAudioTracks()[0]);
    recorder = new MediaRecorder(capture, { mimeType: format.mime, videoBitsPerSecond: 300000 });
    encoder = new VideoEncoder({
      error: report,
      output: chunk => {
        if (stopped || channel.readyState !== "open") return;
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        const unit = outgoingUnit(bytes);
        if (!unit) {
          if (chunk.type === "key") requestKeyframe();
          return;
        }
        if (channel.bufferedAmount > 131072 || (waitingKey && !unit.key)) {
          stats.dropped++;
          requestKeyframe();
          return;
        }
        try {
          channel.send(unit.data);
          stats.sent++;
          stats.bytes += unit.data.byteLength;
          if (unit.key) {
            waitingKey = false;
            if (++stats.keyframes === 1)
              console.info("AstraCalls: H264 sender first IDR", {
                bytes: unit.data.byteLength, width: config.width, height: config.height,
                captureWidth: screens.local.width, captureHeight: screens.local.height,
              });
          }
        } catch {
          // The browser can reject a message when its send queue is full.
          // Do not send dependent delta frames after a lost access unit.
          stats.dropped++;
          requestKeyframe();
          if (channel.readyState !== "open") report();
        }
      },
    });
    encoder.configure(config);
    function configureDecoder() {
      const instance = new VideoDecoder({
        error: () => {
          if (!stopped && decoder === instance) recoverDecoder();
        },
        output: frame => {
          try {
            if (stopped || decoder !== instance || !frame.displayWidth || !frame.displayHeight) return;
            const { width, height } = previewSize(frame.displayWidth, frame.displayHeight);
            const rotation = (frame as VideoFrame & { rotation?: number }).rotation;
            decodedRotation = typeof rotation === "number" ? rotation : 0;
            size(rawPeer, width, height);
            // drawImage applies decoded VideoFrame orientation where supplied,
            // and displayWidth/Height already reflect that orientation.
            peerCtx.drawImage(frame, 0, 0, width, height);
            renderPeer();
            // Only a newly decoded frame painted while recording is evidence.
            if (recorder?.state === "recording") recordedRemote = true;
            stats.decoded++;
            if (!remote) {
              remote = true;
              remoteReady?.();
            }
          } finally { frame.close(); }
        },
      });
      decoder = instance;
      instance.configure({ codec, optimizeForLatency: true });
    }
    function recoverDecoder() {
      if (stopped) return;
      stats.decoderRecoveries++;
      synced = false;
      const old = decoder;
      decoder = undefined;
      try {
        if (old && old.state !== "closed") old.close();
        configureDecoder();
      } catch { report(); }
    }
    configureDecoder();
    channel.onopen = requestKeyframe;
    channel.onmessage = e => {
      if (stopped || !decoder || decoder.state !== "configured" || !(e.data instanceof ArrayBuffer)) return;
      const bytes = new Uint8Array(e.data);
      if (!bytes.length || bytes.length > 524288) return;
      const unit = incomingUnit(bytes);
      if (!unit) return; // parameter sets may arrive separately
      if (decoder.decodeQueueSize > 8) { recoverDecoder(); return; }
      if (!synced && !unit.key) return;
      try {
        decoder.decode(new EncodedVideoChunk({
          type: unit.key ? "key" : "delta",
          timestamp: decodeTimestamp,
          data: unit.data,
        }));
        decodeTimestamp += Math.round(1000000 / config.framerate!);
        synced = true;
      } catch {
        // The DataChannel is deliberately unordered and unreliable in Astra.
        // A damaged picture must not end the call; resync at the next IDR.
        recoverDecoder();
      }
    };
    channel.onclose = () => {
      if (!started || stopped) return;
      // A normal peer hangup can close the DataChannel before the CRM's
      // call-status refresh. Let that owner finish the call first; do not
      // discard a valid archive merely because the transport has ended.
      if (closeGrace) clearTimeout(closeGrace);
      closeGrace = setTimeout(() => { if (!stopped) report(); }, 4000);
    };
    startProcessor(stream.getVideoTracks()[0]);
    timer = setInterval(() => {
      if (stopped || local.readyState < 2) return;
      const track = (local.srcObject as MediaStream | null)?.getVideoTracks()[0];
      if (!track || (processorReader && performance.now() - lastProcessorWall < 500)) return;
      processCapture(local, local.videoWidth, local.videoHeight, track, performance.now() * 1000);
    }, 67);
  } catch (error) {
    stop();
    throw error;
  }
  return {
    screens, camera, microphone, stop, requestKeyframe,
    rotatePeer() {
      manualQuarter = quarterTurn(manualQuarter + 1);
      if (!stopped && remote) renderPeer();
    },
    orientPeer(value: number) {
      if (stopped || peerOrientation === value) return;
      peerOrientation = value;
      if (remote) renderPeer();
    },
    ready: () => started && !stopped && channel.readyState === "open" && encoder?.state === "configured",
    start(id: string, upload: string) {
      if (stopped || started || !recorder) throw new Error("video-state");
      started = true;
      const send = (body: object) => axiosInstance.post("whatsapp-calls/calls/" + id + "/video", {
        upload, format: format.format, ...body,
      });
      void mix?.resume().catch(failArchive);
      timeout = setTimeout(() => { if (channel.readyState !== "open") report(); }, 15000);
      recorder.onerror = failArchive;
      recorder.ondataavailable = e => {
        if (!e.data.size || archiveFailed) return;
        queued += e.data.size;
        if (queued > 4 * 1024 * 1024) { failArchive(); return; }
        sequence = sequence.then(async () => {
          const data = new Uint8Array(await e.data.arrayBuffer());
          for (let offset = 0; offset < data.length; offset += 256 * 1024) {
            const bytes = data.subarray(offset, offset + 256 * 1024);
            let binary = "";
            for (let i = 0; i < bytes.length; i += 8192)
              binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
            const body = { index, chunk: btoa(binary) };
            try { await send(body); } catch { await send(body); }
            index++;
          }
          queued -= e.data.size;
        }).catch(failArchive);
      };
      recorder.onstop = () => {
        const both = recordedLocal && recordedRemote;
        dispose();
        void sequence.then(() => {
          console.info("AstraCalls: video archive completion", {
            chunks: index, recordedLocal, recordedRemote, archiveFailed,
          });
          if (!archiveFailed && index) return send({ index, both });
        }).catch(() => {
          // The server keeps incomplete archives unavailable. Never claim
          // success or relax its validation if the finalize request fails.
          console.warn("AstraCalls: video archive finalize rejected", { both });
        });
      };
      recorder.start(2000);
    },
  };
}
