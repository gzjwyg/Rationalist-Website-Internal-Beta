// Images stored next to a piece (`<piece>/img/…`): dimensions for layout-stable <img> tags, and the
// list of files the /media/ route publishes. No dependency: the few header formats we accept are
// simple to read.

import fs from 'node:fs';
import path from 'node:path';

export const IMAGE_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

/** Above this an image is reported as too heavy for readers in mainland China on mobile data. */
export const IMAGE_WARN_BYTES = 600 * 1024;

export interface ImageInfo {
  width?: number;
  height?: number;
  bytes: number;
}

const cache = new Map<string, { mtime: number; info: ImageInfo | null }>();

/** Reads an image's size from its header; null if the file is missing or not a known format. */
export function imageInfo(file: string): ImageInfo | null {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    return null;
  }
  const hit = cache.get(file);
  if (hit && hit.mtime === stat.mtimeMs) return hit.info;
  const ext = path.extname(file).toLowerCase();
  const buf = fs.readFileSync(file);
  const dims = ext in IMAGE_TYPES ? readDims(buf, ext) : null;
  const info = dims === null ? null : { ...dims, bytes: stat.size };
  cache.set(file, { mtime: stat.mtimeMs, info });
  return info;
}

function readDims(b: Buffer, ext: string): { width?: number; height?: number } | null {
  if (ext === '.png') {
    if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) return null;
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  if (ext === '.gif') {
    if (b.length < 10 || b.toString('ascii', 0, 3) !== 'GIF') return null;
    return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1];
      const len = b.readUInt16BE(i + 2);
      // SOF0–SOF15 carry the frame size, except DHT (C4), JPG (C8) and DAC (CC).
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
        return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
    return null;
  }
  if (ext === '.webp') {
    if (b.length < 30 || b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null;
    const kind = b.toString('ascii', 12, 16);
    if (kind === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === 'VP8L') {
      const bits = b.readUInt32LE(21);
      return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) };
    }
    if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    return null;
  }
  if (ext === '.svg') {
    const head = b.toString('utf8', 0, Math.min(b.length, 4096));
    if (!/<svg[\s>]/i.test(head)) return null;
    const tag = head.match(/<svg[^>]*>/i)?.[0] ?? '';
    const w = Number(tag.match(/\swidth="([\d.]+)(px)?"/)?.[1]);
    const h = Number(tag.match(/\sheight="([\d.]+)(px)?"/)?.[1]);
    if (w && h) return { width: Math.round(w), height: Math.round(h) };
    const vb = tag.match(/viewBox="[\d.\s-]*?([\d.]+)[\s,]+([\d.]+)"/);
    if (vb) return { width: Math.round(Number(vb[1])), height: Math.round(Number(vb[2])) };
    return {};
  }
  return null;
}

/** Image files under a piece folder, as paths relative to it (e.g. "img/figure-1.png"). */
export function listImages(dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    const abs = path.join(dir, rel);
    if (!fs.existsSync(abs)) return;
    for (const d of fs.readdirSync(abs, { withFileTypes: true })) {
      if (d.name.startsWith('.') || d.name.startsWith('_')) continue;
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) walk(r);
      else if (path.extname(d.name).toLowerCase() in IMAGE_TYPES) out.push(r);
    }
  };
  walk('img');
  return out.sort();
}
