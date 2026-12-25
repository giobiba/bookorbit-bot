import { inflateSync } from 'node:zlib';

import jpeg from 'jpeg-js';
import { describe, expect, it } from 'vitest';

import { MAX_SIDE, squareCover } from './cover.js';

/** A white JPEG of this size. */
function white(width: number, height: number): Buffer {
  return jpeg.encode({ width, height, data: Buffer.alloc(width * height * 4, 0xff) }, 90).data;
}

/** The size of a PNG from squareCover, and the alpha of the pixel at x, y. */
function read(png: Buffer): { width: number; height: number; alpha: (x: number, y: number) => number } {
  const width = png.readUInt32BE(16);
  const rows = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
  return {
    width,
    height: png.readUInt32BE(20),
    alpha: (x, y) => rows[y * (1 + width * 4) + 1 + x * 4 + 3],
  };
}

describe('squareCover', () => {
  it('centres a tall cover in a transparent square', () => {
    const { width, height, alpha } = read(squareCover(white(4, 6)));
    expect([width, height]).toEqual([6, 6]);
    expect([0, 1, 4, 5].map((x) => alpha(x, 3))).toEqual([0, 255, 255, 0]);
  });

  it('centres a wide one too', () => {
    const { width, alpha } = read(squareCover(white(6, 4)));
    expect(width).toBe(6);
    expect([0, 1, 4, 5].map((y) => alpha(3, y))).toEqual([0, 255, 255, 0]);
  });

  it('shrinks a large cover', () => {
    const { width, height, alpha } = read(squareCover(white(400, 600)));
    expect([width, height]).toEqual([MAX_SIDE, MAX_SIDE]);
    expect([alpha(0, 0), alpha(MAX_SIDE / 2, MAX_SIDE - 1)]).toEqual([0, 255]);
  });

  it('throws for something that is not a JPEG', () => {
    expect(() => squareCover(new Uint8Array([1, 2, 3]))).toThrow();
  });
});
