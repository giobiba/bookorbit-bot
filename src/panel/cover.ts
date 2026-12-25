// Discord crops a thumbnail to a square, which cuts the top and bottom off a book cover. So a cover is put
// in the middle of a transparent square before it is sent, and keeps its shape. It is also shrunk, since
// Discord shows it small and five full-size PNGs would make each page slow to send.
import { crc32, deflateSync } from 'node:zlib';

import jpeg from 'jpeg-js';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** The square's longest side, about three times what Discord shows. */
export const MAX_SIDE = 256;
/** Bytes per pixel: red, green, blue and alpha. */
const RGBA = 4;

/** A PNG with the JPEG centred in a transparent square. Throws when the bytes are not a JPEG. */
export function squareCover(image: Uint8Array): Buffer {
  const { width, height, data } = shrink(jpeg.decode(image, { useTArray: true, formatAsRGBA: true }));
  const side = Math.max(width, height);
  const left = Math.floor((side - width) / 2);
  const top = Math.floor((side - height) / 2);
  // Each PNG row starts with its filter type (0, none). What is not copied over stays transparent.
  const rowBytes = 1 + side * RGBA;
  const rows = Buffer.alloc(rowBytes * side);
  for (let y = 0; y < height; y++) {
    const row = data.subarray(y * width * RGBA, (y + 1) * width * RGBA);
    rows.set(row, (top + y) * rowBytes + 1 + left * RGBA);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header.set([8, 6], 8); // 8 bits per channel, colour with alpha.
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}

/** The picture at most MAX_SIDE pixels long, each pixel the average of the ones it replaces. */
function shrink(picture: Pixels): Pixels {
  const scale = MAX_SIDE / Math.max(picture.width, picture.height);
  if (scale >= 1) return picture;
  const width = Math.max(1, Math.round(picture.width * scale));
  const height = Math.max(1, Math.round(picture.height * scale));
  const data = new Uint8Array(width * height * RGBA);
  for (let y = 0; y < height; y++) {
    const top = Math.floor((y * picture.height) / height);
    const bottom = Math.floor(((y + 1) * picture.height) / height);
    for (let x = 0; x < width; x++) {
      const left = Math.floor((x * picture.width) / width);
      const right = Math.floor(((x + 1) * picture.width) / width);
      for (let channel = 0; channel < RGBA; channel++) {
        let sum = 0;
        for (let sy = top; sy < bottom; sy++) {
          for (let sx = left; sx < right; sx++)
            sum += picture.data[(sy * picture.width + sx) * RGBA + channel];
        }
        data[(y * width + x) * RGBA + channel] = Math.round(sum / ((bottom - top) * (right - left)));
      }
    }
  }
  return { width, height, data };
}

/** A PNG chunk: length, type, data and a checksum of the last two. */
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  out.set(body, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}
