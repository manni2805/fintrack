import { crc32, deflateSync } from 'node:zlib';
import sharp from 'sharp';

/** Images for the tests, all drawn here: never a logo of a bank or a file from the internet. */

export interface Rgba {
  r: number;
  g: number;
  b: number;
  alpha: number;
}
export const BLUE: Rgba = { r: 20, g: 60, b: 200, alpha: 1 };

/** One plain colour. */
export const plain = (width: number, height: number, background: Rgba = BLUE) =>
  sharp({ create: { width, height, channels: 4, background } });

export const png = (width = 300, height = 200, colour?: Rgba) =>
  plain(width, height, colour).png().toBuffer();
export const jpeg = (width = 300, height = 200, colour?: Rgba) =>
  plain(width, height, colour).jpeg().toBuffer();
export const webp = (width = 300, height = 200, colour?: Rgba) =>
  plain(width, height, colour).webp({ lossless: true }).toBuffer();

/** A photo as a phone takes it: with the place and the camera in its metadata. */
export const jpegWithLocation = () =>
  plain(300, 200)
    .withExif({
      IFD0: { Make: 'Musterkamera' },
      IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '51/1 30/1 0/1' },
    })
    .jpeg()
    .toBuffer();

const twoFrames = () =>
  sharp(Buffer.concat([Buffer.alloc(40 * 40 * 3, 0), Buffer.alloc(40 * 40 * 3, 255)]), {
    raw: { width: 40, height: 80, channels: 3, pageHeight: 40 },
  });
export const animatedWebp = () =>
  twoFrames()
    .webp({ delay: [100, 100] })
    .toBuffer();
export const animatedGif = () =>
  twoFrames()
    .gif({ delay: [100, 100] })
    .toBuffer();

export const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>',
);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function chunk(type: string, data: Buffer): Buffer {
  const content = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const [length, checksum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  checksum.writeUInt32BE(crc32(content));
  return Buffer.concat([length, content, checksum]);
}

/** A valid black PNG with one bit per pixel: huge dimensions in a small file. */
export function blackPng(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.writeUInt8(1, 8);
  const pixels = Buffer.alloc((Math.ceil(width / 8) + 1) * height);
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A PNG that says it is animated (APNG): `acTL` before the pixels, here with two frames. */
export async function animatedPng(): Promise<Buffer> {
  const still = await png(20, 20);
  const afterHeader = PNG_SIGNATURE.length + 25;
  const control = Buffer.alloc(8);
  control.writeUInt32BE(2, 0);
  return Buffer.concat([
    still.subarray(0, afterHeader),
    chunk('acTL', control),
    still.subarray(afterHeader),
  ]);
}

/** The colour of one pixel. */
export async function pixel(image: Buffer, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(image)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const start = (y * info.width + x) * info.channels;
  return [...data.subarray(start, start + info.channels)];
}
