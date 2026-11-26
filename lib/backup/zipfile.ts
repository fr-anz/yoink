import { inflateSync } from "fflate";

/** A backup that cannot be read; the message is shown to the user as-is. */
export class BackupError extends Error {
  override name = "BackupError";
}

export interface ZipEntry {
  name: string;
  /** 0 = stored, 8 = deflate. */
  method: number;
  compressedSize: number;
  size: number;
  localOffset: number;
}

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const EOCD_MIN = 22;
const MAX_COMMENT = 0xffff;
/** Guards inflating a single entry (vault.json, SVGs) against decompression bombs. */
const MAX_INFLATED_BYTES = 512 * 1024 * 1024;

const view = async (blob: Blob) => new DataView(await blob.arrayBuffer());

/**
 * List a ZIP's entries from its central directory. Reads only the archive's
 * tail and directory, so large backups are never loaded whole into memory.
 * ZIP64 archives (over 4 GB or 65,535 entries) are not supported.
 */
export async function readZipEntries(file: Blob): Promise<Map<string, ZipEntry>> {
  const tailStart = Math.max(0, file.size - EOCD_MIN - MAX_COMMENT);
  const tail = await view(file.slice(tailStart));
  let eocd = -1;
  for (let i = tail.byteLength - EOCD_MIN; i >= 0; i--) {
    if (tail.getUint32(i, true) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new BackupError("This file is not a ZIP archive.");

  const count = tail.getUint16(eocd + 10, true);
  const dirSize = tail.getUint32(eocd + 12, true);
  const dirOffset = tail.getUint32(eocd + 16, true);
  if (count === 0xffff || dirOffset === 0xffffffff)
    throw new BackupError("ZIP64 archives are not supported.");
  if (dirOffset + dirSize > file.size) throw new BackupError("The ZIP archive is truncated.");

  const dir = await view(file.slice(dirOffset, dirOffset + dirSize));
  const decoder = new TextDecoder();
  const entries = new Map<string, ZipEntry>();
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (p + 46 > dir.byteLength || dir.getUint32(p, true) !== CENTRAL_SIG)
      throw new BackupError("The ZIP directory is corrupt.");
    const nameLen = dir.getUint16(p + 28, true);
    const name = decoder.decode(new Uint8Array(dir.buffer, dir.byteOffset + p + 46, nameLen));
    entries.set(name, {
      name,
      method: dir.getUint16(p + 10, true),
      compressedSize: dir.getUint32(p + 20, true),
      size: dir.getUint32(p + 24, true),
      localOffset: dir.getUint32(p + 42, true),
    });
    p += 46 + nameLen + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
  }
  return entries;
}

/** An entry's contents. Stored entries are zero-copy slices of `file`. */
export async function readZipEntry(file: Blob, entry: ZipEntry): Promise<Blob> {
  const header = await view(file.slice(entry.localOffset, entry.localOffset + 30));
  if (header.byteLength < 30 || header.getUint32(0, true) !== LOCAL_SIG)
    throw new BackupError(`The ZIP entry ${entry.name} is corrupt.`);
  const start = entry.localOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const end = start + entry.compressedSize;
  if (end > file.size) throw new BackupError(`The ZIP entry ${entry.name} is truncated.`);
  const data = file.slice(start, end);

  if (entry.method === 0) return data;
  if (entry.method !== 8)
    throw new BackupError(`The ZIP entry ${entry.name} uses an unsupported compression method.`);
  if (entry.size > MAX_INFLATED_BYTES)
    throw new BackupError(`The ZIP entry ${entry.name} is too large.`);
  try {
    const out = inflateSync(new Uint8Array(await data.arrayBuffer()), {
      out: new Uint8Array(entry.size),
    });
    if (out.length !== entry.size) throw new Error("size mismatch");
    return new Blob([out]);
  } catch {
    throw new BackupError(`The ZIP entry ${entry.name} is corrupt.`);
  }
}
