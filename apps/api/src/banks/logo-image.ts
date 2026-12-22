import { BANK_LOGO_MAX_SIDE, ErrorCode } from '@fintrack/shared';
import type { SharpOptions } from 'sharp';
import { ApiException } from '../http/api-exception.js';
import { stillImageType } from './image-type.js';

/** Width and height of a stored logo, in pixels. */
export const LOGO_SIZE = 128;

/** Longest time the decoder may work on one image. */
const DECODE_SECONDS = 10;

/** The only loaders of libvips that may run: three formats, and only from memory. */
const LOADERS = [
  'VipsForeignLoadPngBuffer',
  'VipsForeignLoadJpegBuffer',
  'VipsForeignLoadWebpBuffer',
];

const INPUT: SharpOptions = {
  // Damaged input is refused, not repaired. The default, but this must not change with an update.
  failOn: 'warning',
  limitInputPixels: BANK_LOGO_MAX_SIDE * BANK_LOGO_MAX_SIDE,
  unlimited: false,
  autoOrient: true,
};

async function loadSharp() {
  const { default: sharp } = await import('sharp');
  sharp.block({ operation: ['VipsForeignLoad'] });
  sharp.unblock({ operation: LOADERS });
  // Nothing of an upload stays in memory, and one image uses one thread.
  sharp.cache(false);
  sharp.concurrency(1);
  return sharp;
}

/**
 * Loaded with the first image: the API then starts without the memory of the native library, and also
 * on a processor that the library does not support (ADR 0029).
 */
let library: ReturnType<typeof loadSharp> | undefined;

const unsupported = () => new ApiException(415, ErrorCode.IMAGE_TYPE_UNSUPPORTED);
const unreadable = () => new ApiException(422, ErrorCode.IMAGE_UNREADABLE);

/**
 * Draws an uploaded logo anew: a PNG of 128 × 128 pixels in sRGB without metadata, the whole logo in
 * the middle, the rest transparent (B27, ADR 0029). Nothing of the original file is kept. Refuses
 * anything but a still PNG, JPEG or WebP by its content, too many pixels before decoding them, and a
 * damaged file.
 */
export async function logoImage(original: Buffer): Promise<Buffer> {
  const type = stillImageType(original);
  if (type === null) throw unsupported();
  library ??= loadSharp();
  const sharp = await library;

  // Reads the header only. Without the limit of the library, which would call too many pixels damaged.
  const header = await sharp(original, { ...INPUT, limitInputPixels: false })
    .metadata()
    .catch(() => {
      throw unreadable();
    });
  if (header.format !== type || (header.pages ?? 1) > 1) throw unsupported();
  if (Math.max(header.width, header.height) > BANK_LOGO_MAX_SIDE) {
    throw new ApiException(422, ErrorCode.IMAGE_DIMENSIONS_TOO_LARGE, {
      maxSide: BANK_LOGO_MAX_SIDE,
    });
  }

  return sharp(original, INPUT)
    .resize(LOGO_SIZE, LOGO_SIZE, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .toColourspace('srgb')
    .png({ compressionLevel: 9 })
    .timeout({ seconds: DECODE_SECONDS })
    .toBuffer()
    .catch(() => {
      throw unreadable();
    });
}
