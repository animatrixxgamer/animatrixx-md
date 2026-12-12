import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import config from '../../config.js';
import { splitAnimatedWebp } from './webp.js';

const exec = promisify(execFile);

/**
 * MEDIA TOOLCHAIN
 * ===============
 * Everything image / video / audio in this bot funnels through ffmpeg and
 * yt-dlp. Both are ordinary binaries — we shell out to them instead of
 * linking native modules, because native modules are what make Baileys bots
 * fail to install on Termux and on cheap VPS images.
 *
 * `which()` caches the availability check so we only pay for it once.
 */

const available = new Map();

/** Is a binary callable? Cached per process. */
export async function has(bin) {
  if (available.has(bin)) return available.get(bin);
  let ok = false;
  try {
    await exec(bin, ['-version'], { timeout: 8000 });
    ok = true;
  } catch {
    ok = false;
  }
  available.set(bin, ok);
  return ok;
}

/** Run a binary and return stdout as a Buffer. Throws with stderr on failure. */
export async function runBuffer(bin, args, { timeout = 120_000, cwd } = {}) {
  try {
    const { stdout } = await exec(bin, args, {
      timeout,
      cwd,
      maxBuffer: 512 * 1024 * 1024,
      encoding: 'buffer',
    });
    return Buffer.from(stdout);
  } catch (err) {
    const msg = String(err?.stderr ?? err?.message ?? err).slice(0, 400);
    throw new Error(`${path.basename(bin)} failed: ${msg}`);
  }
}

/** Run a binary and discard stdout (for "write a file" operations). */
export async function run(bin, args, opts = {}) {
  return runBuffer(bin, args, opts);
}

/** A throwaway directory that must be cleaned up by the caller. */
export async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'amx-'));
}

/** Best-effort recursive delete — never throws. */
export async function cleanup(dir) {
  if (!dir) return;
  await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
}

/**
 * Download the media attached to a WhatsApp message into a Buffer.
 *
 * `downloadMediaMessage` is imported lazily so that this module stays usable
 * (and testable) without a live socket.
 */
export async function downloadMedia(m, sock) {
  const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
  try {
    return await downloadMediaMessage(
      m,
      'buffer',
      {},
      {
        // If WhatsApp expired the media URL, asking the phone to re-upload is
        // the only way to get the bytes back.
        reuploadRequest: sock?.updateMediaMessage?.bind(sock),
        logger: undefined,
      }
    );
  } catch (err) {
    throw new Error(`could not download media: ${err?.message ?? err}`);
  }
}

/** Pull the first media-bearing node out of a message (handles wrappers). */
export function mediaNode(message) {
  if (!message) return null;
  const KEYS = [
    'imageMessage',
    'videoMessage',
    'audioMessage',
    'stickerMessage',
    'documentMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
  ];
  for (const key of KEYS) {
    if (!message[key]) continue;
    if (key.startsWith('viewOnce')) {
      return mediaNode(message[key].message) ?? { type: key, node: message[key] };
    }
    return { type: key, node: message[key] };
  }
  if (message.ephemeralMessage) return mediaNode(message.ephemeralMessage.message);
  return null;
}

/** `.webp` sticker from an image buffer. */
export async function imageToSticker(buffer) {
  if (!(await has(config.media.ffmpeg))) throw new Error('ffmpeg is not installed');
  const dir = await tempDir();
  try {
    const input = path.join(dir, 'in');
    const output = path.join(dir, 'out.webp');
    await fs.writeFile(input, buffer);
    const size = config.media.stickerSize;
    await run(config.media.ffmpeg, [
      '-y',
      '-i', input,
      '-vf',
      `scale=${size}:${size}:force_original_aspect_ratio=decrease,format=rgba,` +
        `pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=#00000000`,
      '-c:v', 'libwebp',
      '-preset', 'default',
      '-loop', '0',
      '-vsync', '0',
      '-pix_fmt', 'yuva420p',
      output,
    ]);
    return await fs.readFile(output);
  } finally {
    await cleanup(dir);
  }
}

/** Animated `.webp` sticker from a short video buffer. */
export async function videoToSticker(buffer) {
  if (!(await has(config.media.ffmpeg))) throw new Error('ffmpeg is not installed');
  const dir = await tempDir();
  try {
    const input = path.join(dir, 'in');
    const output = path.join(dir, 'out.webp');
    await fs.writeFile(input, buffer);
    const secs = config.media.stickerSeconds;
    const size = config.media.stickerSize;
    await run(config.media.ffmpeg, [
      '-y',
      '-ss', '0',
      '-t', String(secs),
      '-i', input,
      '-vf',
      `fps=12,scale=${size}:${size}:force_original_aspect_ratio=decrease,` +
        `pad=${size}:${size}:(ow-iw)/2:(oh-ih)/2:color=#00000000`,
      '-c:v', 'libwebp',
      '-loop', '0',
      '-pix_fmt', 'yuva420p',
      '-an',
      '-q:v', '60',
      output,
    ]);
    return await fs.readFile(output);
  } finally {
    await cleanup(dir);
  }
}

/** Sticker (static or animated) → PNG. */
export async function stickerToImage(buffer) {
  if (!(await has(config.media.ffmpeg))) throw new Error('ffmpeg is not installed');
  const dir = await tempDir();
  try {
    const input = path.join(dir, 'in.webp');
    const output = path.join(dir, 'out.png');
    await fs.writeFile(input, buffer);
    await run(config.media.ffmpeg, ['-y', '-i', input, '-frames:v', '1', output]);
    return await fs.readFile(output);
  } finally {
    await cleanup(dir);
  }
}

/** Sticker → MP4 (so an animated sticker can be watched anywhere). */
export async function stickerToVideo(buffer) {
  if (!(await has(config.media.ffmpeg))) throw new Error('ffmpeg is not installed');
  const dir = await tempDir();
  try {
    const input = path.join(dir, 'in.webp');
    const output = path.join(dir, 'out.mp4');
    await fs.writeFile(input, buffer);

    try {
      // Fast path: ffmpeg builds with a full animated-WebP demuxer.
      await run(config.media.ffmpeg, [
        '-y',
        '-i', input,
        '-movflags', 'faststart',
        '-pix_fmt', 'yuv420p',
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        output,
      ]);
      return await fs.readFile(output);
    } catch (err) {
      // Slow path: demux the ANMF frames ourselves and feed a PNG sequence.
      const anim = splitAnimatedWebp(buffer);
      if (!anim) throw err;

      for (let i = 0; i < anim.frames.length; i += 1) {
        const framePath = path.join(dir, `frame${String(i).padStart(4, '0')}.webp`);
        const pngPath = path.join(dir, `frame${String(i).padStart(4, '0')}.png`);
        await fs.writeFile(framePath, anim.frames[i]);
        // Decode one still frame — works on every ffmpeg build.
        await run(config.media.ffmpeg, ['-y', '-i', framePath, '-frames:v', '1', pngPath]);
        await fs.rm(framePath, { force: true });
      }

      await run(config.media.ffmpeg, [
        '-y',
        '-framerate', String(anim.fps),
        '-i', path.join(dir, 'frame%04d.png'),
        '-c:v', 'libx264',
        '-pix_fmt', 'yuv420p',
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        '-movflags', 'faststart',
        output,
      ]);
      return await fs.readFile(output);
    }
  } finally {
    await cleanup(dir);
  }
}

/** Extract the audio track of any media buffer into an mp3. */
export async function toAudio(buffer) {
  const dir = await tempDir();
  try {
    const input = path.join(dir, 'in');
    const output = path.join(dir, 'out.mp3');
    await fs.writeFile(input, buffer);
    await run(config.media.ffmpeg, ['-y', '-i', input, '-vn', '-b:a', '128k', output], {
      timeout: 180_000,
    });
    return await fs.readFile(output);
  } finally {
    await cleanup(dir);
  }
}

/** Shrink a video so it actually fits through WhatsApp's document limit. */
export async function compressVideo(buffer, crf = 30) {
  const dir = await tempDir();
  try {
    const input = path.join(dir, 'in.mp4');
    const output = path.join(dir, 'out.mp4');
    await fs.writeFile(input, buffer);
    await run(
      config.media.ffmpeg,
      ['-y', '-i', input, '-vcodec', 'libx264', '-crf', String(crf), '-preset', 'veryfast', '-acodec', 'aac', output],
      { timeout: 300_000 }
    );
    return await fs.readFile(output);
  } finally {
    await cleanup(dir);
  }
}

/**
 * Text → animated sticker. Renders one PNG frame with three text colours and
 * cycles them, which gives the "blinking neon" look without needing a canvas
 * library.
 */
export async function textToSticker(text, { colour = 'white' } = {}) {
  if (!(await has(config.media.ffmpeg))) throw new Error('ffmpeg is not installed');
  const dir = await tempDir();
  try {
    const size = config.media.stickerSize;
    const safe = String(text).replace(/[\\':%]/g, ' ').slice(0, 90);
    const frames = [];
    for (let i = 0; i < 3; i += 1) {
      const frame = path.join(dir, `f${i}.png`);
      const tint = i === 0 ? colour : i === 1 ? 'cyan' : 'magenta';
      await run(config.media.ffmpeg, [
        '-y',
        '-f', 'lavfi',
        '-i', `color=c=black@0.0:s=${size}x${size}:d=1`,
        '-vf',
        `drawtext=text='${safe}':fontcolor=${tint}:fontsize=42:` +
          `x=(w-text_w)/2:y=(h-text_h)/2:borderw=2:bordercolor=black`,
        '-frames:v', '1',
        frame,
      ]);
      frames.push(frame);
    }
    const pattern = path.join(dir, 'f%d.png');
    const output = path.join(dir, 'out.webp');
    await run(config.media.ffmpeg, [
      '-y',
      '-framerate', '2',
      '-i', pattern,
      '-c:v', 'libwebp',
      '-loop', '0',
      '-pix_fmt', 'yuva420p',
      '-q:v', '70',
      output,
    ]);
    return await fs.readFile(output);
  } finally {
    await cleanup(dir);
  }
}

/** Probe a media buffer's duration in seconds (0 when unknown). */
export async function duration(buffer) {
  const dir = await tempDir();
  try {
    const input = path.join(dir, 'in');
    await fs.writeFile(input, buffer);
    const { stdout } = await exec(config.media.ffmpeg, ['-i', input], { encoding: 'utf8' })
      .catch((err) => ({ stdout: String(err?.stderr ?? '') }));
    const match = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(String(stdout));
    if (!match) return 0;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  } finally {
    await cleanup(dir);
  }
}

/**
 * yt-dlp passthrough.
 *
 * Returns `{ buffer, title, ext, filesize }`. The caller decides whether to
 * send it as video, audio or document.
 */
export async function download(url, { audio = false, quality = '720' } = {}) {
  if (!(await has(config.media.ytDlp))) {
    throw new Error('yt-dlp is not installed (pip install -U yt-dlp)');
  }
  const dir = await tempDir();
  try {
    const out = path.join(dir, 'media.%(ext)s');
    const args = [
      '--no-playlist',
      '--no-warnings',
      '--restrict-filenames',
      '--max-filesize', `${config.limits.maxDownloadMb}M`,
      '--match-filter', `duration < ${config.media.maxDuration}`,
      '-o', out,
    ];
    if (audio) {
      args.push('-x', '--audio-format', 'mp3', '--audio-quality', '128K');
    } else {
      args.push(
        '-f',
        `bestvideo[height<=${quality}][ext=mp4]+bestaudio[ext=m4a]/best[height<=${quality}][ext=mp4]/best`
      );
      args.push('--merge-output-format', 'mp4');
    }
    args.push('--print', 'title', url);

    const { stdout } = await exec(config.media.ytDlp, args, {
      timeout: 600_000,
      maxBuffer: 16 * 1024 * 1024,
      encoding: 'utf8',
    });

    const files = (await fs.readdir(dir)).filter((f) => f.startsWith('media.'));
    if (!files.length) throw new Error('nothing was downloaded');
    const file = path.join(dir, files[0]);
    const buffer = await fs.readFile(file);
    const stat = await fs.stat(file);
    return {
      buffer,
      title: String(stdout).trim().split('\n').pop() || 'media',
      ext: path.extname(file).slice(1) || 'mp4',
      filesize: stat.size,
    };
  } finally {
    await cleanup(dir);
  }
}
