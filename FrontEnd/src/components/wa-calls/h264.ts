type Unit = { type: number; start: number; end: number };

// Byte stream format is Annex B; both three- and four-byte start codes occur.
// Preserve complete NAL units, including their original prefix.
export function annexBUnits(bytes: Uint8Array): Unit[] {
  const units: Unit[] = [];
  let previous: Unit | undefined;
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (bytes[i] || bytes[i + 1]) continue;
    const header = bytes[i + 2] === 1 ? i + 3 :
      bytes[i + 2] === 0 && bytes[i + 3] === 1 ? i + 4 : 0;
    if (!header || header >= bytes.length) continue;
    if (previous) { previous.end = i; units.push(previous); }
    previous = { type: bytes[header] & 31, start: i, end: bytes.length };
    i = header - 1;
  }
  if (previous) units.push(previous);
  return units;
}

// IDR access units must include the SPS/PPS needed to initialize a decoder.
// Annex-B encoders normally include both. Also handle a bridge or encoder
// which sends parameter sets separately or omits already published sets.
// One cache belongs to one encoder/decoder stream; never reuse across calls.
export function h264AccessUnits() {
  let sps: Uint8Array<ArrayBuffer> | undefined, pps: Uint8Array<ArrayBuffer> | undefined;
  return (bytes: Uint8Array<ArrayBuffer>) => {
    const units = annexBUnits(bytes);
    let hasSps = false, hasPps = false, idr = false, picture = false;
    for (const u of units) {
      if (u.type === 7) { sps = bytes.slice(u.start, u.end); hasSps = true; }
      if (u.type === 8) { pps = bytes.slice(u.start, u.end); hasPps = true; }
      if (u.type === 5) idr = true;
      if (u.type >= 1 && u.type <= 5) picture = true;
    }
    if (!picture) return undefined;
    if (!idr) return { data: bytes, key: false };
    if (!sps || !pps) return undefined;
    if (hasSps && hasPps) return { data: bytes, key: true };
    // Preserve SPS -> PPS -> IDR ordering even if only PPS or SPS is present.
    // Prefix both cached sets; harmless duplicates when one is already in AU.
    const data = new Uint8Array(sps.length + pps.length + bytes.length);
    data.set(sps, 0);
    data.set(pps, sps.length);
    data.set(bytes, sps.length + pps.length);
    return { data, key: true };
  };
}
