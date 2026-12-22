/** The formats the API takes apart; everything else is refused before a decoder sees it. */
export type ImageType = 'png' | 'jpeg' | 'webp';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_START = Buffer.from([0xff, 0xd8, 0xff]);
/** Bit of the feature flags of a WebP in the extended format (`VP8X`). */
const WEBP_ANIMATION = 0x02;

const ascii = (image: Buffer, start: number) => image.toString('latin1', start, start + 4);

/** An APNG has the chunk `acTL` before its pixels; decoders that do not know it show one frame. */
function isAnimatedPng(image: Buffer): boolean {
  let start = PNG_SIGNATURE.length;
  // Length (4), type (4), data, checksum (4).
  while (start + 8 <= image.length) {
    const type = ascii(image, start + 4);
    if (type === 'acTL') return true;
    if (type === 'IDAT') return false;
    start += 12 + image.readUInt32BE(start);
  }
  return false;
}

const isAnimatedWebp = (image: Buffer): boolean =>
  ascii(image, 12) === 'VP8X' && ((image[20] ?? 0) & WEBP_ANIMATION) !== 0;

/** The type by the content of a still image, or `null` for any other content. */
export function stillImageType(image: Buffer): ImageType | null {
  if (image.subarray(0, 8).equals(PNG_SIGNATURE)) return isAnimatedPng(image) ? null : 'png';
  if (image.subarray(0, 3).equals(JPEG_START)) return 'jpeg';
  if (ascii(image, 0) === 'RIFF' && ascii(image, 8) === 'WEBP') {
    return isAnimatedWebp(image) ? null : 'webp';
  }
  return null;
}
