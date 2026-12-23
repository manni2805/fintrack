# 0029 – Uploaded images are drawn anew with sharp, within fixed limits

- Status: accepted
- Date: 2026-12-22
- Deciders: Claude Code (security and architecture decisions, delegated by the owner); who may upload a logo is decided in [ADR 0011](0011-household-permissions-and-isolation.md)

## Context and problem statement

FinTrack ships no bank logos, but a household can upload its own ([S17](../reference/screens/S17-banks-and-logos.md), [B27](../reference/screens/B27-bank-logo.md)). It is the first upload of FinTrack. An uploaded image is untrusted input for a decoder written in C, can grow from a few kilobytes to gigabytes when decoded, can carry a script (SVG) or the place where a photo was taken, and is shown to other people. What does the API accept, what does it do with it, and with which library?

## Considered options

1. **Store the file as it is** and check only its type: no library, but metadata, damaged files and files that are two formats at once reach the browsers of all members.
2. **sharp 0.35.6** (2026-11-28, Apache-2.0) with prebuilt libvips 8.18.8 (LGPL-3.0-or-later).
3. **Pure JavaScript or WebAssembly.** jimp 2.3.1 (MIT) is plain JavaScript and has no memory errors of C, but it brings no WebP; that needs a WebAssembly plugin of its own. It decodes the whole image on the event loop, so one large upload would stop the API for everybody unless it ran in a worker. wasm-vips 0.0.20 has the features of libvips in a sandbox, but calls itself 0.0 and takes 12 MB as well.

## Decision outcome

Chosen option 2: every upload is decoded and **drawn anew with sharp**, pinned exactly. It reads all three formats, works outside the event loop, decodes in strips where the format allows it, and has the switches for the limits below.

### What was checked

- **Age and scripts:** 24 days old when added. No install script; the binaries are optional packages of npm for Alpine (musl) and glibc on x64 and arm64, Windows and macOS, and the lockfile has them all.
- **Known vulnerabilities:** none for 0.35.6 (OSV, GitHub advisories, `pnpm audit`). Versions before 0.35.5 have some with high severity, so updates of sharp matter and come through Dependabot like all others.
- **Licence:** Apache-2.0 and LGPL-3.0-or-later are compatible with AGPL-3.0-or-later. libvips is a separate shared library that can be replaced; `NOTICE` names it, its licence and where its source is. FinTrack publishes no image yet: self-hosters build it, and npm delivers the library to them. **Before a prebuilt image is published**, the texts of the licences of libvips and its libraries have to be in it, because the npm package only lists them. The list is in `/app/licenses/3rdpartylicenses.txt` of the API image.
- **Cost**, measured with the built image on x64: 398 → 428 MB on disk, 81 → 90 MB to download; start 2.6 s and memory at rest 115 → 117 MB, both unchanged, because the library is loaded with the first upload. The first upload adds about 10 MB.

### Limits

- **Size:** at most 2 MB, refused from `Content-Length` or, without one, with the first byte too many while reading. The upload is the raw body, not `multipart/form-data`: one file needs no parser. nginx allows 2100 kB for this one address and 1 MB for all others.
- **Type by content only.** The API looks at the first bytes itself, before the library sees the file: a still PNG, JPEG or WebP. `Content-Type` and file names do not count. Animated PNG and WebP are refused, as are SVG, GIF and everything else.
- **Loaders:** all loaders of libvips are blocked except those three, and those read from memory only. SVG, PDF, TIFF, HEIF and files on disk cannot be opened even by a mistake in the check above.
- **Dimensions:** at most 4096 pixels wide and high, read from the header before a pixel is decoded, and once more as the pixel limit of the library.
- **Damaged input** is refused (`failOn: 'warning'`), not repaired. Decoding ends after 10 seconds.
- **Load:** one image at a time per API process, with one thread and without the cache of libvips; an upload waits up to 10 seconds and then answers `503 IMAGE_BUSY`. 30 uploads in 15 minutes per account. The most expensive image found (4096 × 4096, 16 bit, interlaced, 716 kB) took 1.9 seconds and raised the peak of the container from 193 to 288 MB; afterwards the memory went back.
- **Result:** a PNG of 128 × 128 pixels in sRGB, 8 bit, without metadata; turned upright, the whole logo in the middle, transparency kept, transparent where it does not fill the square. The original is never stored, logged or returned. The table accepts only a PNG of at most 128 KiB.

The library is loaded with the first image. That keeps the start and the memory of instances that never use it, and an x64 processor without SSE4.2, which the prebuilt library does not support, only loses the upload and not FinTrack.

### How the image is served

- To every member of the household, with `Content-Type: image/png`, `nosniff`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'; sandbox` and `Cross-Origin-Resource-Policy: same-origin`.
- **`Cache-Control: private, no-cache` with the version as `ETag`,** like the rest of the API ([ADR 0013](0013-csp-and-security-headers.md)). The browser asks before every use: `304` without the image while it is the same, `404` once it was removed, `401` without a session. A long lifetime with the version in the address would save these small requests, but the browser would then show a logo from its cache after the session ended or the user was removed from the household. `Clear-Site-Data: "cache"` empties the cache at a sign-out, but not when a session expires.
- The version is random and new with every upload. As `?v=` in the address it makes an open page draw a replaced logo; the API ignores it.

Changes of logos are not in the audit log, which is for security events, like those of accounts. A user who reaches the limit is (`rateLimit.exceeded`).

### Consequences

- Good: what other members see is always an image FinTrack has drawn.
- Good: the profile photo can use the same way later.
- Bad: a decoder in C runs in the API process. The three loaders, the limits and updates reduce the risk; the container runs without root, without capabilities and with a read-only file system.
- Bad: the API image grows by about 30 MB, also for those who never upload a logo.
- Bad: a self-hoster whose own reverse proxy allows less than 2 MB has to raise that limit.

## More information

- [API: banks and their logos](../reference/api.md#banks-and-their-logos), [data model](../reference/data-model.md#bank_logo)
- sharp: [constructor options](https://sharp.pixelplumbing.com/api-constructor/), [`block`, `cache`, `concurrency`](https://sharp.pixelplumbing.com/api-utility/), [prebuilt binaries](https://sharp.pixelplumbing.com/install/)
