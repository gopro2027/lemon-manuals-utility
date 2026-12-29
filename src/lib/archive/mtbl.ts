import fs from "node:fs";
import zlib from "node:zlib";

/** Reader for MTBL files (immutable sorted key/value tables). Format: github.com/farsightsec/mtbl */

const METADATA_SIZE = 512;
const MAGIC_V1 = 0x77846676;
const MAGIC_V2 = 0x4d54424c;
const COMPRESSION = { none: 0, zlib: 2, zstd: 5 } as const;

/** The block is missing or corrupt, usually because the archive is still downloading. */
export class MissingBlockError extends Error {
  name = "MissingBlockError";
  /** By name, because `next dev` reloads this module while the open archive keeps the old class. */
  static [Symbol.hasInstance](e: unknown) {
    return (e as Error | null)?.name === "MissingBlockError";
  }
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? (n >>> 1) ^ 0x82f63b78 : n >>> 1;
  return n >>> 0;
});
export function crc32c(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function varint(b: Buffer, o: number): [value: number, next: number] {
  let value = 0;
  let mult = 1;
  for (let i = 0; i < 10; i++) {
    const c = b[o++];
    if (c === undefined) break;
    value += (c & 127) * mult;
    if (c < 128) return [value, o];
    mult *= 128;
  }
  throw new MissingBlockError("Invalid varint");
}

class Block {
  private restarts: number;
  private count: number;
  private wide: boolean;

  constructor(private data: Buffer) {
    this.count = data.readUInt32LE(data.length - 4);
    this.restarts = data.length - 4 - this.count * 4;
    this.wide = this.restarts > 0xffffffff;
    if (this.wide) this.restarts = data.length - 4 - this.count * 8;
    if (this.count < 1 || this.restarts < 0) throw new MissingBlockError("Invalid block");
  }

  private restart(i: number): number {
    return this.wide
      ? Number(this.data.readBigUInt64LE(this.restarts + i * 8))
      : this.data.readUInt32LE(this.restarts + i * 4);
  }

  /** Entries with key >= target, in order. Yielded buffers are views; copy them to keep them. */
  *from(target: Buffer): Generator<[key: Buffer, value: Buffer]> {
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      const [, a] = varint(this.data, this.restart(mid));
      const [len, b] = varint(this.data, a);
      const [, k] = varint(this.data, b);
      if (Buffer.compare(this.data.subarray(k, k + len), target) < 0) lo = mid;
      else hi = mid - 1;
    }
    let o = this.restart(lo);
    let key: Buffer = Buffer.alloc(0);
    while (o < this.restarts) {
      const [shared, a] = varint(this.data, o);
      const [own, b] = varint(this.data, a);
      const [size, k] = varint(this.data, b);
      const suffix = this.data.subarray(k, k + own);
      key = shared ? Buffer.concat([key.subarray(0, shared), suffix]) : suffix;
      o = k + own + size;
      if (Buffer.compare(key, target) >= 0) yield [key, this.data.subarray(k + own, o)];
    }
  }
}

export class MtblReader {
  readonly entries: number;
  readonly indexBytes: number;
  private fd: number;
  private index: Block;
  private compression: number;
  private v1: boolean;
  private cache = new Map<number, Block>();

  constructor(readonly path: string, private cacheBlocks = 256) {
    this.fd = fs.openSync(path, "r");
    try {
      const size = fs.fstatSync(this.fd).size;
      if (size < METADATA_SIZE) throw new MissingBlockError(`${path} is too small`);
      const meta = this.read(size - METADATA_SIZE, METADATA_SIZE);
      const magic = meta.readUInt32LE(METADATA_SIZE - 4);
      if (magic !== MAGIC_V1 && magic !== MAGIC_V2)
        throw new MissingBlockError(`${path} is not a complete MTBL file`);
      this.v1 = magic === MAGIC_V1;
      const u64 = (i: number) => Number(meta.readBigUInt64LE(i * 8));
      this.compression = u64(2);
      if (!(Object.values(COMPRESSION) as number[]).includes(this.compression))
        throw new Error(`Unsupported MTBL compression ${this.compression}`);
      this.entries = u64(3);
      const raw = this.readRaw(u64(0));
      this.indexBytes = raw.length;
      this.index = new Block(raw);
    } catch (e) {
      fs.closeSync(this.fd);
      throw e;
    }
  }

  close() {
    fs.closeSync(this.fd);
  }

  private read(offset: number, length: number): Buffer {
    const b = Buffer.allocUnsafe(length);
    let done = 0;
    while (done < length) {
      const n = fs.readSync(this.fd, b, done, length - done, offset + done);
      if (!n) throw new MissingBlockError("Unexpected end of file");
      done += n;
    }
    return b;
  }

  private readRaw(offset: number): Buffer {
    const head = this.read(offset, 16);
    const [length, crcAt] = this.v1 ? [head.readUInt32LE(0), 4] : varint(head, 0);
    if (!length) throw new MissingBlockError("This part of the archive has not been downloaded");
    const raw = this.read(offset + crcAt + 4, length);
    if (crc32c(raw) !== head.readUInt32LE(crcAt))
      throw new MissingBlockError("This part of the archive is incomplete or damaged");
    return raw;
  }

  private block(offset: number): Block {
    const hit = this.cache.get(offset);
    if (hit) {
      this.cache.delete(offset);
      this.cache.set(offset, hit);
      return hit;
    }
    const raw = this.readRaw(offset);
    const data =
      this.compression === COMPRESSION.zstd ? zlib.zstdDecompressSync(raw)
      : this.compression === COMPRESSION.zlib ? zlib.inflateSync(raw)
      : raw;
    const block = new Block(data);
    this.cache.set(offset, block);
    if (this.cache.size > this.cacheBlocks) this.cache.delete(this.cache.keys().next().value!);
    return block;
  }

  get(key: string): Buffer | null {
    const target = Buffer.from(key);
    // Each index entry holds a key >= the last key of its block, so the first match is the only candidate.
    for (const [, at] of this.index.from(target)) {
      for (const [k, v] of this.block(varint(at, 0)[0]).from(target)) return k.equals(target) ? v : null;
      return null;
    }
    return null;
  }

  /** All entries whose key starts with prefix, in key order. */
  *scan(prefix: string): Generator<[key: string, value: Buffer]> {
    const target = Buffer.from(prefix);
    for (const [, at] of this.index.from(target)) {
      for (const [k, v] of this.block(varint(at, 0)[0]).from(target)) {
        if (!k.subarray(0, target.length).equals(target)) return;
        yield [k.toString(), v];
      }
    }
  }
}
