// A small animated GIF89a encoder for the sprites (cards/src/sprite-gif.ts): RGBA frames of one size in, one GIF out, looping,
// one shared palette (exact when the frames hold 255 colours or fewer, else a median cut), an optional transparent colour
// (alpha under 128). Pure: no canvas, no dependency. LZW as in the GIF89a specification (and omggif's encoder).

export type Rgba = Uint8Array | Uint8ClampedArray;
export type GifOptions = { delayCs: number; transparent?: boolean; background?: [number, number, number] };

const key = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

/** Up to `max` colours for the weighted colours given: themselves when few enough, else a median cut (boxes split on their
 *  widest channel at the median colour, each box's colour its mean weighted by use). */
export function paletteOf(counts: Map<number, number>, max: number): number[] {
  const colours = [...counts.keys()];
  if (colours.length <= max) return colours;
  type Box = { items: number[] };
  const ch = (c: number, i: number): number => (c >> (16 - 8 * i)) & 255;
  const range = (b: Box): [number, number] => {
    let best = 0, span = -1;
    for (let i = 0; i < 3; i++) {
      let lo = 255, hi = 0;
      for (const c of b.items) { const v = ch(c, i); if (v < lo) lo = v; if (v > hi) hi = v; }
      if (hi - lo > span) { span = hi - lo; best = i; }
    }
    return [best, span];
  };
  const boxes: Box[] = [{ items: colours }];
  while (boxes.length < max) {
    let pick = -1, widest = 0;
    boxes.forEach((b, i) => { if (b.items.length > 1) { const [, span] = range(b); if (span > widest) { widest = span; pick = i; } } });
    if (pick < 0) break;
    const box = boxes[pick] as Box, [axis] = range(box);
    box.items.sort((a, b) => ch(a, axis) - ch(b, axis));
    const cut = Math.ceil(box.items.length / 2);                      // half of the colours each side: rare colours keep their slots
    boxes.splice(pick, 1, { items: box.items.slice(0, cut) }, { items: box.items.slice(cut) });
  }
  return boxes.map((b) => {
    let w = 0, r = 0, g = 0, bl = 0;
    for (const c of b.items) { const n = counts.get(c) ?? 0; w += n; r += ch(c, 0) * n; g += ch(c, 1) * n; bl += ch(c, 2) * n; }
    return key(Math.round(r / w), Math.round(g / w), Math.round(bl / w));
  });
}

/** The LZW-coded image data of `indices`, in sub-blocks of at most 255 bytes, ending with the block terminator. */
function lzw(minCodeSize: number, indices: Uint8Array): number[] {
  const out: number[] = [];
  let block: number[] = [], acc = 0, bits = 0;
  const byte = (b: number): void => { block.push(b); if (block.length === 255) { out.push(255, ...block); block = []; } };
  const clear = 1 << minCodeSize, eoi = clear + 1;
  let size = minCodeSize + 1, next = eoi + 1;
  const emit = (code: number): void => { acc |= code << bits; bits += size; while (bits >= 8) { byte(acc & 255); acc >>>= 8; bits -= 8; } };
  let table = new Map<number, number>();
  emit(clear);
  let prefix = indices[0] ?? 0;
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i] as number, entry = (prefix << 8) | k, found = table.get(entry);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    if (next === 4096) { emit(clear); table = new Map(); size = minCodeSize + 1; next = eoi + 1; }
    else { if (next >= 1 << size) size++; table.set(entry, next++); }
    prefix = k;
  }
  emit(prefix);
  emit(eoi);
  if (bits > 0) byte(acc & 255);
  if (block.length) out.push(block.length, ...block);
  out.push(0);
  return out;
}

/** An animated GIF of `frames` (RGBA, width × height each), looping forever, `delayCs` hundredths of a second a frame. */
export function encodeGif(width: number, height: number, frames: Rgba[], opts: GifOptions): Uint8Array {
  const transparent = Boolean(opts.transparent);
  const counts = new Map<number, number>();
  for (const f of frames) for (let p = 0; p < f.length; p += 4) {
    if (transparent && (f[p + 3] as number) < 128) continue;
    const c = key(f[p] as number, f[p + 1] as number, f[p + 2] as number);
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  const bg = opts.background ? key(...opts.background) : 0;
  if (!transparent && opts.background) counts.delete(bg);                  // the background keeps its own exact slot
  const colours = paletteOf(counts, 255);
  const slots = [bg, ...colours];                                          // slot 0: the transparent colour, or the background
  const bitsFor = Math.max(1, Math.ceil(Math.log2(slots.length)));
  const tableSize = 1 << bitsFor, minCodeSize = Math.max(2, bitsFor);
  const exact = new Map<number, number>();
  slots.forEach((c, i) => { if (!(transparent && i === 0) && !exact.has(c)) exact.set(c, i); });
  const first = transparent ? 1 : 0;
  const nearest = (c: number): number => {
    const hit = exact.get(c);
    if (hit !== undefined) return hit;
    let best = first, dist = Infinity;
    for (let i = first; i < slots.length; i++) {
      const s = slots[i] as number, dr = ((s >> 16) & 255) - ((c >> 16) & 255), dg = ((s >> 8) & 255) - ((c >> 8) & 255), db = (s & 255) - (c & 255);
      const d = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (d < dist) { dist = d; best = i; }
    }
    exact.set(c, best);
    return best;
  };
  const out: number[] = [];
  const u16 = (n: number): void => { out.push(n & 255, (n >> 8) & 255); };
  out.push(...[...'GIF89a'].map((c) => c.charCodeAt(0)));
  u16(width); u16(height);
  out.push(0xf0 | (bitsFor - 1), 0, 0);                                    // global table, 8 bits a channel, background 0
  for (let i = 0; i < tableSize; i++) { const c = slots[i] ?? 0; out.push((c >> 16) & 255, (c >> 8) & 255, c & 255); }
  out.push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0);   // loop forever
  for (const f of frames) {
    out.push(0x21, 0xf9, 4, transparent ? (2 << 2) | 1 : 0); u16(opts.delayCs); out.push(0, 0);     // disposal: back to background
    out.push(0x2c); u16(0); u16(0); u16(width); u16(height); out.push(0);
    const indices = new Uint8Array(width * height);
    for (let p = 0, i = 0; i < indices.length; i++, p += 4) {
      indices[i] = transparent && (f[p + 3] as number) < 128 ? 0 : nearest(key(f[p] as number, f[p + 1] as number, f[p + 2] as number));
    }
    out.push(minCodeSize);
    for (const b of lzw(minCodeSize, indices)) out.push(b);              // no spread: a big frame is many bytes
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}
