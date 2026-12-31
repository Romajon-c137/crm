export function quarterTurn(value: number) {
  return ((value % 4) + 4) % 4;
}

// Astra sends orientation as quarter-turns. Its own widget applies 1/3 only
// to raw landscape frames, not a portrait frame which has already been
// rotated. Canvas drawImage respects WebCodecs' explicit frame.rotation.
// A 180-degree device orientation alone cannot distinguish already upright
// pixels from upside-down pixels; as in Astra, let the operator correct
// ambiguous orientation without touching the negotiated video stream.
export function astraPeerRotation(width: number, height: number, orientation?: number, decodedRotation = 0, manualQuarter = 0): number {
  const auto = decodedRotation === 0 && width > height && (orientation === 1 || orientation === 3)
    ? orientation : 0;
  return quarterTurn(auto + manualQuarter) * 90;
}
export function fitVideoFrame(sw: number, sh: number, dw: number, dh: number) {
  const scale = Math.min(dw / sw, dh / sh);
  const width = sw * scale, height = sh * scale;
  return { x: (dw - width) / 2, y: (dh - height) / 2, width, height };
}

// The Astra bridge has a fixed 160x120 transport raster. Fill it with a
// centered crop rather than baking in black borders (contain) or distorting
// the source. The preview and archive use the uncropped source separately.
export function fillVideoFrame(sw: number, sh: number, dw: number, dh: number) {
  const scale = Math.max(dw / sw, dh / sh);
  const width = dw / scale, height = dh / scale;
  return { x: (sw - width) / 2, y: (sh - height) / 2, width, height };
}
export function previewSize(width: number, height: number) {
  const scale = Math.min(1, 640 / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
export function rotatedSize(width: number, height: number, rotation: number) {
  return rotation % 180 ? { width: height, height: width } : { width, height };
}
