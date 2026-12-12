import config from '../../config.js';
import {
  compressVideo,
  download,
  downloadMedia,
  duration,
  has,
  imageToSticker,
  mediaNode,
  stickerToImage,
  stickerToVideo,
  textToSticker,
  toAudio,
  videoToSticker,
} from '../lib/media.js';
import { getGuard } from '../lib/guard.js';

/**
 * MEDIA PACK
 * ==========
 * Stickers, converters and downloads. Every command here follows the same
 * two rules:
 *
 *   1. take the *quoted* message if there is one, otherwise the message itself
 *   2. never die on a user error — answer with what was wrong
 */

/** Which message should we read the media from? */
function source(ctx) {
  if (ctx.quoted?.message && mediaNode(ctx.quoted.message)) return ctx.quoted;
  if (mediaNode(ctx.m.message)) return ctx.m;
  return null;
}

function mb(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const NEED_MEDIA = 'Reply to an image, video or sticker (or send one with the command as the caption).';

export default [
  // ------------------------------------------------------------------
  // STICKERS
  // ------------------------------------------------------------------
  {
    name: 'sticker',
    aliases: ['s', 'stiker', 'steal'],
    category: 'media',
    description: 'Turn an image, video or sticker into a sticker',
    usage: '.sticker (reply to media)',
    async execute(ctx) {
      const src = source(ctx);
      if (!src) return ctx.reply(NEED_MEDIA);
      const node = mediaNode(src.message);

      await ctx.reply('🎨 Making the sticker…');
      const buffer = await downloadMedia(src, ctx.sock);

      let webp;
      if (node.type === 'videoMessage' || node.type === 'stickerMessage') {
        const animated = node.type === 'videoMessage' || Boolean(node.node?.isAnimated);
        webp = animated ? await videoToSticker(buffer) : await imageToSticker(buffer);
      } else {
        webp = await imageToSticker(buffer);
      }

      await ctx.sendMessage(
        ctx.chat,
        { sticker: webp },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'toimg',
    aliases: ['toimage', 'stickertoimg'],
    category: 'media',
    description: 'Turn a sticker back into a PNG image',
    usage: '.toimg (reply to a sticker)',
    async execute(ctx) {
      const src = source(ctx);
      if (!src) return ctx.reply('Reply to a sticker.');
      const buffer = await downloadMedia(src, ctx.sock);
      const png = await stickerToImage(buffer);
      await ctx.sendMessage(ctx.chat, { image: png, caption: '🖼️ Sticker → image' }, { quoted: ctx.m });
    },
  },

  {
    name: 'tovid',
    aliases: ['togif', 'sticker2video'],
    category: 'media',
    description: 'Turn an animated sticker into an MP4',
    usage: '.tovid (reply to a sticker)',
    async execute(ctx) {
      const src = source(ctx);
      if (!src) return ctx.reply('Reply to an animated sticker.');
      const buffer = await downloadMedia(src, ctx.sock);
      const mp4 = await stickerToVideo(buffer);
      await ctx.sendMessage(ctx.chat, { video: mp4, caption: '🎬 Sticker → video' }, { quoted: ctx.m });
    },
  },

  {
    name: 'attp',
    aliases: ['textsticker', 'quotesticker'],
    category: 'media',
    description: 'Animated text sticker',
    usage: '.attp your text here',
    async execute(ctx) {
      const text = ctx.args.join(' ').trim();
      if (!text) return ctx.reply(`Usage: ${config.bot.prefix}attp <text>`);
      const webp = await textToSticker(text.slice(0, 90));
      await ctx.sendMessage(ctx.chat, { sticker: webp }, { quoted: ctx.m });
    },
  },

  // ------------------------------------------------------------------
  // AUDIO / VIDEO CONVERSION
  // ------------------------------------------------------------------
  {
    name: 'tomp3',
    aliases: ['toaudio', 'extractaudio'],
    category: 'media',
    description: 'Pull the audio out of a video / voice note',
    usage: '.tomp3 (reply to media)',
    async execute(ctx) {
      const src = source(ctx);
      if (!src) return ctx.reply(NEED_MEDIA);
      await ctx.reply('🎧 Extracting audio…');
      const buffer = await downloadMedia(src, ctx.sock);
      const mp3 = await toAudio(buffer);
      await ctx.sendMessage(
        ctx.chat,
        { audio: mp3, mimetype: 'audio/mpeg', fileName: 'audio.mp3' },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'shrink',
    aliases: ['compress', 'smaller'],
    category: 'media',
    description: 'Compress a video so it sends faster',
    usage: '.shrink [crf 18-40] (reply to a video)',
    async execute(ctx) {
      const src = source(ctx);
      if (!src) return ctx.reply('Reply to a video.');
      const crf = Math.min(40, Math.max(18, Number(ctx.args[0]) || 30));
      await ctx.reply(`🗜️ Compressing at CRF ${crf}…`);
      const buffer = await downloadMedia(src, ctx.sock);
      const out = await compressVideo(buffer, crf);
      await ctx.sendMessage(
        ctx.chat,
        {
          video: out,
          caption: `🗜️ ${mb(buffer.length)} → ${mb(out.length)}`,
          mimetype: 'video/mp4',
        },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'mediainfo',
    aliases: ['fileinfo', 'probe'],
    category: 'media',
    description: 'Size, type and duration of quoted media',
    usage: '.mediainfo (reply to media)',
    async execute(ctx) {
      const src = source(ctx);
      if (!src) return ctx.reply(NEED_MEDIA);
      const node = mediaNode(src.message);
      const inner = node.node ?? {};
      const buffer = await downloadMedia(src, ctx.sock);
      const secs = node.type === 'videoMessage' || node.type === 'audioMessage' ? await duration(buffer) : 0;
      await ctx.reply(
        `*╭┈───〔 MEDIA 〕┈───⊷*\n` +
          `*├✦ Type:* ${node.type}\n` +
          `*├✦ Mime:* ${inner.mimetype ?? '—'}\n` +
          `*├✦ Size:* ${mb(buffer.length)}\n` +
          `*├✦ Duration:* ${secs ? `${secs.toFixed(1)}s` : '—'}\n` +
          `*├✦ Dimensions:* ${inner.width ?? '—'}×${inner.height ?? '—'}\n` +
          `*╰───────────────────⊷*`
      );
    },
  },

  // ------------------------------------------------------------------
  // DOWNLOADERS
  // ------------------------------------------------------------------
  {
    name: 'ytdl',
    aliases: ['yt', 'video', 'dl'],
    category: 'media',
    description: 'Download a video (YouTube, X, TikTok…)',
    usage: '.ytdl <url or search words>',
    async execute(ctx) {
      const input = ctx.args.join(' ').trim();
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}ytdl <url or search>`);
      const url = /^https?:\/\//i.test(input) ? input : `ytsearch1:${input}`;

      await ctx.reply('⬇️ Downloading… this can take a minute.');
      const { buffer, title, ext, filesize } = await download(url);

      if (filesize > 95 * 1024 * 1024) {
        return ctx.reply(`❌ That file is ${mb(filesize)} — too big for WhatsApp.`);
      }

      const isVideo = ['mp4', 'mkv', 'webm', 'mov'].includes(ext);
      await ctx.sendMessage(
        ctx.chat,
        isVideo
          ? { video: buffer, caption: `🎬 *${title}*\n📦 ${mb(filesize)}`, mimetype: 'video/mp4' }
          : { document: buffer, fileName: `${title || 'file'}.${ext}`, mimetype: 'application/octet-stream', caption: title },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'yta',
    aliases: ['play', 'song', 'mp3', 'ytmp3'],
    category: 'media',
    description: 'Download just the audio',
    usage: '.yta <url or song name>',
    async execute(ctx) {
      const input = ctx.args.join(' ').trim();
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}yta <url or song>`);
      const url = /^https?:\/\//i.test(input) ? input : `ytsearch1:${input}`;

      await ctx.reply('🎵 Fetching audio…');
      const { buffer, title, filesize } = await download(url, { audio: true });
      await ctx.sendMessage(
        ctx.chat,
        { audio: buffer, mimetype: 'audio/mpeg', fileName: `${title || 'audio'}.mp3`, ptt: false },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'tiktok',
    aliases: ['tt', 'ttdl'],
    category: 'media',
    description: 'Download a TikTok without the watermark',
    usage: '.tiktok <url>',
    async execute(ctx) {
      const url = ctx.args[0];
      if (!url) return ctx.reply(`Usage: ${config.bot.prefix}tiktok <url>`);
      await ctx.reply('⬇️ Pulling the TikTok…');
      const { buffer, filesize, title } = await download(url, { quality: '1080' });
      await ctx.sendMessage(
        ctx.chat,
        { video: buffer, caption: `🎵 ${title}\n📦 ${mb(filesize)}`, mimetype: 'video/mp4' },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'ig',
    aliases: ['instagram', 'insta', 'reels'],
    category: 'media',
    description: 'Download an Instagram reel / post video',
    usage: '.ig <url>',
    async execute(ctx) {
      const url = ctx.args[0];
      if (!url) return ctx.reply(`Usage: ${config.bot.prefix}ig <url>`);
      await ctx.reply('⬇️ Pulling from Instagram…');
      const { buffer, filesize, title } = await download(url, { quality: '1080' });
      await ctx.sendMessage(
        ctx.chat,
        { video: buffer, caption: `📸 ${title}\n📦 ${mb(filesize)}`, mimetype: 'video/mp4' },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'xdl',
    aliases: ['twitter', 'tweet', 'xvideo'],
    category: 'media',
    description: 'Download a video from X / Twitter',
    usage: '.xdl <url>',
    async execute(ctx) {
      const url = ctx.args[0];
      if (!url) return ctx.reply(`Usage: ${config.bot.prefix}xdl <url>`);
      await ctx.reply('⬇️ Pulling from X…');
      const { buffer, filesize, title } = await download(url, { quality: '1080' });
      await ctx.sendMessage(
        ctx.chat,
        { video: buffer, caption: `🐦 ${title}\n📦 ${mb(filesize)}`, mimetype: 'video/mp4' },
        { quoted: ctx.m }
      );
    },
  },

  // ------------------------------------------------------------------
  // VIEW-ONCE
  // ------------------------------------------------------------------
  {
    name: 'vv',
    aliases: ['viewonce', 'openonce', 'readviewonce'],
    category: 'media',
    description: 'Re-open a view-once photo the guard captured',
    usage: '.vv (reply to the view-once, or send alone for the last one)',
    async execute(ctx) {
      const guard = getGuard();
      if (!guard) return ctx.reply('Guard is not attached.');

      // Reply to the view-once bubble → use its id.
      const quotedId = ctx.quoted?.key?.id;
      const bucket = guard.viewOnce.get(ctx.chat);

      let item = quotedId ? bucket?.get(quotedId) : null;
      if (!item && bucket) item = [...bucket.values()].pop();

      if (!item) {
        // Last resort: any view-once we cached in any chat with this person.
        for (const [, map] of guard.viewOnce) {
          const last = [...map.values()].pop();
          if (last) item = last;
        }
      }
      if (!item) return ctx.reply('No view-once media cached yet. It has to arrive while the bot is running.');

      const isVideo = String(item.mimetype || '').startsWith('video');
      await ctx.sendMessage(
        ctx.chat,
        isVideo
          ? { video: item.buffer, caption: '👁️ View-once' }
          : { image: item.buffer, caption: '👁️ View-once' },
        { quoted: ctx.m }
      );
    },
  },

  // ------------------------------------------------------------------
  // STATUS / DIAGNOSTICS
  // ------------------------------------------------------------------
  {
    name: 'tools',
    aliases: ['mediatools', 'mstatus'],
    category: 'media',
    description: 'Are ffmpeg / yt-dlp available?',
    usage: '.tools',
    async execute(ctx) {
      const ff = await has(config.media.ffmpeg);
      const yt = await has(config.media.ytDlp);
      await ctx.reply(
        `*╭┈───〔 MEDIA TOOLS 〕┈───⊷*\n` +
          `*├✦ ffmpeg:* ${ff ? '✅ ready' : '❌ missing'}\n` +
          `*├✦ yt-dlp:* ${yt ? '✅ ready' : '❌ missing'}\n` +
          `*╰───────────────────⊷*\n` +
          (ff && yt
            ? '_Everything is available._'
            : ff
              ? '_Install yt-dlp: `pip install -U yt-dlp`_'
              : '_Install ffmpeg: `pkg install ffmpeg` (Termux) / `apt install ffmpeg`_')
      );
    },
  },
];
