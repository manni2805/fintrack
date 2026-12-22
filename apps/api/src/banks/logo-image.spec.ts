import { createHash } from 'node:crypto';
import { ErrorCode } from '@fintrack/shared';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  BLUE,
  SVG,
  animatedGif,
  animatedPng,
  animatedWebp,
  blackPng,
  jpeg,
  jpegWithLocation,
  pixel,
  plain,
  png,
  webp,
} from '../../test/images.js';
import { logoImage } from './logo-image.js';

const TRANSPARENT = 0;
const isBlue = ([r = 0, g = 0, b = 0, alpha = 0]: number[]) =>
  Math.abs(r - BLUE.r) < 6 && Math.abs(g - BLUE.g) < 6 && Math.abs(b - BLUE.b) < 6 && alpha === 255;

describe('logoImage', () => {
  it.each([
    ['PNG', png],
    ['JPEG', jpeg],
    ['WebP', webp],
  ])('makes a 128 px PNG of a %s, whole and not stretched', async (_, image) => {
    const logo = await logoImage(await image(300, 150));
    expect(await sharp(logo).metadata()).toMatchObject({
      format: 'png',
      width: 128,
      height: 128,
      space: 'srgb',
      depth: 'uchar',
      channels: 4,
    });
    // 300 × 150 becomes 128 × 64 in the middle.
    for (const y of [34, 64, 93]) expect(isBlue(await pixel(logo, 1, y))).toBe(true);
    for (const y of [0, 30, 97, 127]) {
      expect((await pixel(logo, 64, y))[3]).toBe(TRANSPARENT);
    }
  });

  it('keeps transparency', async () => {
    const logo = await logoImage(await png(128, 128, { ...BLUE, alpha: 0.5 }));
    expect((await pixel(logo, 64, 64))[3]).toBe(128);
  });

  it.each([
    [1, 1],
    [4096, 1],
    [1, 4096],
    [4096, 4096],
  ])('takes %i × %i pixels', async (width, height) => {
    const metadata = await sharp(await logoImage(blackPng(width, height))).metadata();
    expect([metadata.width, metadata.height]).toEqual([128, 128]);
  });

  it('drops every piece of metadata, also the place where a photo was taken', async () => {
    const photo = await jpegWithLocation();
    expect(photo.includes('Musterkamera')).toBe(true);
    expect((await sharp(photo).metadata()).exif).toBeDefined();
    const logo = await logoImage(photo);
    const metadata = await sharp(logo).metadata();
    for (const kind of ['exif', 'icc', 'iptc', 'xmp', 'comments'] as const) {
      expect([kind, metadata[kind]]).toEqual([kind, undefined]);
    }
    expect(logo.includes('Musterkamera')).toBe(false);
  });

  it('turns a photo upright before it drops the orientation', async () => {
    // Stored lying (200 × 100) with "turn by 90°": it is shown 100 × 200.
    const photo = await plain(200, 100).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const logo = await logoImage(photo);
    expect(isBlue(await pixel(logo, 64, 2))).toBe(true);
    expect((await pixel(logo, 2, 64))[3]).toBe(TRANSPARENT);
  });

  it('converts the colours of another profile to sRGB', async () => {
    const colour = { r: 200, g: 60, b: 40, alpha: 1 };
    const wide = await plain(128, 128, colour).withIccProfile('p3').png().toBuffer();
    const stored = (await sharp(wide, { ignoreIcc: true }).raw().toBuffer())[0]!;
    const [r = 0] = await pixel(await logoImage(wide), 64, 64);
    // The numbers in the file are those of Display P3; the logo has the ones of sRGB again.
    expect(Math.abs(stored - colour.r)).toBeGreaterThan(8);
    expect(Math.abs(r - colour.r)).toBeLessThan(4);
  });

  it('takes a CMYK and a 16-bit grey image', async () => {
    const cmyk = await plain(64, 64).toColourspace('cmyk').jpeg().toBuffer();
    expect((await sharp(cmyk).metadata()).space).toBe('cmyk');
    const grey = await plain(64, 64).removeAlpha().toColourspace('grey16').png().toBuffer();
    expect((await sharp(grey).metadata()).depth).toBe('ushort');
    for (const image of [cmyk, grey]) {
      expect(await sharp(await logoImage(image)).metadata()).toMatchObject({
        space: 'srgb',
        depth: 'uchar',
      });
    }
  });

  it.each<[string, () => Buffer | Promise<Buffer>]>([
    ['an SVG', () => SVG],
    ['an animated GIF', animatedGif],
    ['an animated WebP', animatedWebp],
    ['an animated PNG', animatedPng],
    ['a TIFF', () => plain(10, 10).tiff().toBuffer()],
    ['an AVIF', () => plain(16, 16).avif().toBuffer()],
    ['a text', () => Buffer.from('not an image')],
    ['nothing', () => Buffer.alloc(0)],
  ])('refuses %s', async (_, image) => {
    await expect(logoImage(await image())).rejects.toMatchObject({
      status: 415,
      code: ErrorCode.IMAGE_TYPE_UNSUPPORTED,
    });
  });

  it.each([
    [20_000, 20_000],
    [4097, 1],
    [1, 4097],
  ])('refuses %i × %i pixels before it decodes them', async (width, height) => {
    const image = blackPng(width, height);
    expect(image.length).toBeLessThan(100_000);
    const started = performance.now();
    await expect(logoImage(image)).rejects.toMatchObject({
      status: 422,
      code: ErrorCode.IMAGE_DIMENSIONS_TOO_LARGE,
      params: { maxSide: 4096 },
    });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it.each<[string, () => Promise<Buffer>]>([
    ['a PNG that ends early', async () => half(await noise('png'))],
    ['a JPEG that ends early', async () => half(await noise('jpeg'))],
    ['a WebP that ends early', async () => half(await noise('webp'))],
    ['only the first bytes of a PNG', async () => (await png()).subarray(0, 12)],
    [
      'a PNG with a wrong checksum',
      async () => {
        const image = await noise('png');
        const middle = Math.floor(image.length / 2);
        image.writeUInt8(image.readUInt8(middle) ^ 0xff, middle);
        return image;
      },
    ],
  ])('refuses %s', async (_, image) => {
    await expect(logoImage(await image())).rejects.toMatchObject({
      status: 422,
      code: ErrorCode.IMAGE_UNREADABLE,
    });
  });

  it('opens no other format, also when asked directly', async () => {
    const gif = await animatedGif();
    await logoImage(await png());
    await expect(sharp(gif).metadata()).rejects.toThrow(/unsupported image format/);
    await expect(sharp(SVG).metadata()).rejects.toThrow(/unsupported image format/);
  });
});

const half = (image: Buffer) => image.subarray(0, Math.floor(image.length / 2));

/** An image that does not compress to a few bytes. */
function noise(format: 'png' | 'jpeg' | 'webp'): Promise<Buffer> {
  const pixels = createHash('shake256', { outputLength: 200 * 200 * 3 })
    .update('logo')
    .digest();
  return sharp(pixels, { raw: { width: 200, height: 200, channels: 3 } })
    .toFormat(format)
    .toBuffer();
}
