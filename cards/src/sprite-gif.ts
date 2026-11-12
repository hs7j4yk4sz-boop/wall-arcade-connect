// The sprites as GIFs (people.html's DOWNLOAD, the admin's DOWNLOAD ALL SPRITES): a Sprite Party sheet is 4 × 4 frames of
// 48 px (row 0 walks away, 1 right, 2 towards us, 3 left), 4 steps of 130 ms. Decoded with @napi-rs/canvas, encoded by
// cards/src/gif.ts.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { encodeGif, type Rgba } from './gif.js';

const FRAME = 48, STEPS = 4, FRONT = 2, DELAY_CS = 13;
export const PAPER: [number, number, number] = [0xfb, 0xf8, 0xec];

/** The four frames of the walk towards us, RGBA 48 × 48 each; null when the bytes are not a 192 × 192 sheet. */
export async function frontFrames(png: Uint8Array): Promise<Uint8ClampedArray[] | null> {
  let image;
  try { image = await loadImage(Buffer.from(png)); } catch { return null; }
  if (image.width !== FRAME * 4 || image.height !== FRAME * 4) return null;
  const canvas = createCanvas(image.width, image.height), ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0);
  return Array.from({ length: STEPS }, (_, s) => ctx.getImageData(s * FRAME, FRONT * FRAME, FRAME, FRAME).data as unknown as Uint8ClampedArray);
}

/** One frame scaled by an integer, nearest neighbour (pixel art stays sharp), into `into` (width `stride`) at x, y. */
function blit(frame: Rgba, scale: number, into: Uint8Array, stride: number, x: number, y: number): void {
  for (let fy = 0; fy < FRAME; fy++) for (let fx = 0; fx < FRAME; fx++) {
    const p = (fy * FRAME + fx) * 4;
    if ((frame[p + 3] as number) < 128) continue;
    for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
      const q = ((y + fy * scale + dy) * stride + x + fx * scale + dx) * 4;
      into[q] = frame[p] as number; into[q + 1] = frame[p + 1] as number; into[q + 2] = frame[p + 2] as number; into[q + 3] = 255;
    }
  }
}

/** A character walking towards us: 192 × 192, transparent, looping. */
export async function walkGif(png: Uint8Array): Promise<Uint8Array | null> {
  const frames = await frontFrames(png);
  return frames ? walkGifOf(frames) : null;
}
export function walkGifOf(frames: Uint8ClampedArray[]): Uint8Array {
  const size = FRAME * 4;
  return encodeGif(size, size, frames.map((f) => { const out = new Uint8Array(size * size * 4); blit(f, 4, out, size, 0, 0); return out; }), { delayCs: DELAY_CS, transparent: true });
}

/** Everyone walking together, in step: a grid of 96 px cells on the paper, as many columns as keeps it about 16:9. */
export async function groupGif(pngs: Uint8Array[]): Promise<Uint8Array | null> {
  return groupGifOf((await Promise.all(pngs.map(frontFrames))).filter((f): f is Uint8ClampedArray[] => Boolean(f)));
}
export function groupGifOf(all: Uint8ClampedArray[][]): Uint8Array | null {
  if (!all.length) return null;
  const cell = FRAME * 2, cols = Math.max(1, Math.min(all.length, Math.ceil(Math.sqrt(all.length * 16 / 9)))), rows = Math.ceil(all.length / cols);
  const width = cols * cell, height = rows * cell;
  const frames = Array.from({ length: STEPS }, (_, s) => {
    const out = new Uint8Array(width * height * 4);
    for (let i = 0; i < out.length; i += 4) { out[i] = PAPER[0]; out[i + 1] = PAPER[1]; out[i + 2] = PAPER[2]; out[i + 3] = 255; }
    all.forEach((f, i) => {
      const lastRow = Math.floor(i / cols) === rows - 1, inRow = lastRow ? all.length - (rows - 1) * cols : cols;
      const x = (i % cols) * cell + (lastRow ? Math.floor((cols - inRow) * cell / 2) : 0);   // the last row centred
      blit(f[s] as Uint8ClampedArray, 2, out, width, x, Math.floor(i / cols) * cell);
    });
    return out;
  });
  return encodeGif(width, height, frames, { delayCs: DELAY_CS, background: PAPER });
}
