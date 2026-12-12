/**
 * ANIMATED WEBP SPLITTER
 * ======================
 * WhatsApp stickers are animated WebP files. Plenty of ffmpeg builds —
 * including the stock Ubuntu 6.x package — ship a *still* WebP decoder only
 * and choke on the ANIM/ANMF chunks with "image data not found".
 *
 * So we do the demuxing ourselves: walk the RIFF container, pull every ANMF
 * frame out, and rebuild each frame as a standalone still WebP that any
 * ffmpeg can decode. From there it is just an image sequence.
 *
 * Spec: https://developers.google.com/speed/webp/docs/riff_container
 */

const u24 = (buf, o) => buf[o] | (buf[o + 1] << 8) | (buf[o + 2] << 16);

function readChunks(buf, start, end) {
  const chunks = [];
  let o = start;
  while (o + 8 <= end) {
    const fourcc = buf.toString('ascii', o, o + 4);
    const size = buf.readUInt32LE(o + 4);
    const dataStart = o + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > end) break;
    chunks.push({ fourcc, data: buf.subarray(dataStart, dataEnd) });
    o = dataEnd + (size % 2); // chunks are padded to even lengths
  }
  return chunks;
}

function chunk(fourcc, data) {
  const header = Buffer.alloc(8);
  header.write(fourcc, 0, 'ascii');
  header.writeUInt32LE(data.length, 4);
  const pad = data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0);
  return Buffer.concat([header, data, pad]);
}

/** Rebuild one frame (ALPH + VP8/VP8L) as a standalone still WebP. */
function buildStill(frame, canvasW, canvasH) {
  const hasAlpha = frame.chunks.some((c) => c.fourcc === 'ALPH');
  const vpx = frame.chunks.find((c) => c.fourcc === 'VP8 ' || c.fourcc === 'VP8L');
  if (!vpx) return null;

  // VP8X: 1 byte flags, 3 reserved, 3 canvas width-1, 3 canvas height-1.
  const vp8xData = Buffer.alloc(10);
  vp8xData[0] = hasAlpha ? 0x10 : 0x00;
  const w = Math.max(1, Math.min(16384, canvasW || frame.width));
  const h = Math.max(1, Math.min(16384, canvasH || frame.height));
  vp8xData.writeUIntLE(w - 1, 4, 3);
  vp8xData.writeUIntLE(h - 1, 7, 3);

  const parts = [chunk('VP8X', vp8xData)];
  for (const c of frame.chunks) {
    if (c.fourcc === 'ALPH' || c.fourcc === 'VP8 ' || c.fourcc === 'VP8L') {
      parts.push(chunk(c.fourcc, c.data));
    }
  }

  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'ascii');
  return Buffer.concat([header, body]);
}

/**
 * @returns {null | { frames: Buffer[], width: number, height: number, fps: number, loops: number }}
 *   `null` when the file is not an animated WebP.
 */
export function splitAnimatedWebp(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;

  const chunks = readChunks(buf, 12, Math.min(buf.length, 12 + buf.readUInt32LE(4)));
  let canvasW = 0;
  let canvasH = 0;
  let loops = 0;

  const vp8x = chunks.find((c) => c.fourcc === 'VP8X');
  if (vp8x) {
    canvasW = u24(vp8x.data, 4) + 1;
    canvasH = u24(vp8x.data, 7) + 1;
  }

  const anim = chunks.find((c) => c.fourcc === 'ANIM');
  if (anim && anim.data.length >= 6) loops = anim.data.readUInt16LE(4);

  const frames = [];
  let totalDuration = 0;

  for (const c of chunks) {
    if (c.fourcc !== 'ANMF' || c.data.length < 16) continue;
    const width = u24(c.data, 6) + 1;
    const height = u24(c.data, 9) + 1;
    const duration = u24(c.data, 12); // ms
    const sub = readChunks(c.data, 16, c.data.length);
    const still = buildStill({ chunks: sub, width, height }, canvasW || width, canvasH || height);
    if (still) {
      frames.push(still);
      totalDuration += duration || 100;
    }
  }

  if (frames.length < 2) return null;

  const avg = totalDuration / frames.length || 100;
  // Stickers are usually 12-16 fps; keep it in a sane range.
  const fps = Math.min(25, Math.max(5, Math.round(1000 / avg)));

  return {
    frames,
    width: canvasW || 0,
    height: canvasH || 0,
    fps,
    loops,
    durationMs: totalDuration,
  };
}

/** Cheap check: does this look like an animated WebP? */
export function isAnimatedWebp(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return false;
  if (buf.toString('ascii', 0, 4) !== 'RIFF') return false;
  const head = buf.toString('ascii', 0, Math.min(buf.length, 4096));
  return head.includes('ANIM') || head.includes('ANMF');
}
