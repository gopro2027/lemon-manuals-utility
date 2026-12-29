import fs from "node:fs";
import zlib from "node:zlib";
import { crc32c } from "../src/lib/archive/mtbl";

/** Minimal MTBL v2 writer, so tests never need real archive content. */
const varint = (n: number) => {
  const out: number[] = [];
  while (n > 127) { out.push((n % 128) | 128); n = Math.floor(n / 128); }
  return Buffer.from([...out, n]);
};
function block(entries: [Buffer, Buffer][]): Buffer {
  const parts: Buffer[] = [];
  const restarts: number[] = [];
  let size = 0;
  let prev = Buffer.alloc(0);
  entries.forEach(([k, v], i) => {
    let shared = 0;
    if (i % 16 === 0) restarts.push(size);
    else while (shared < Math.min(prev.length, k.length) && prev[shared] === k[shared]) shared++;
    const e = Buffer.concat([varint(shared), varint(k.length - shared), varint(v.length), k.subarray(shared), v]);
    parts.push(e);
    size += e.length;
    prev = Buffer.from(k);
  });
  const tail = Buffer.alloc(restarts.length * 4 + 4);
  restarts.forEach((r, i) => tail.writeUInt32LE(r, i * 4));
  tail.writeUInt32LE(restarts.length, restarts.length * 4);
  return Buffer.concat([...parts, tail]);
}
const frame = (raw: Buffer) => {
  const crc = Buffer.alloc(4);
  crc.writeUInt32LE(crc32c(raw));
  return Buffer.concat([varint(raw.length), crc, raw]);
};

export function writeMtbl(file: string, data: Record<string, string | Buffer>, perBlock = 40): { blockOffsets: number[] } {
  const entries = Object.entries(data).map(([k, v]) => [Buffer.from(k), Buffer.from(v as string)] as [Buffer, Buffer]);
  entries.sort((a, b) => Buffer.compare(a[0], b[0]));
  const out: Buffer[] = [];
  const index: [Buffer, Buffer][] = [];
  const blockOffsets: number[] = [];
  let at = 0;
  for (let i = 0; i < entries.length; i += perBlock) {
    const chunk = entries.slice(i, i + perBlock);
    const f = frame(zlib.zstdCompressSync(block(chunk)));
    index.push([chunk[chunk.length - 1][0], varint(at)]);
    blockOffsets.push(at);
    out.push(f);
    at += f.length;
  }
  const meta = Buffer.alloc(512);
  meta.writeBigUInt64LE(BigInt(at), 0);
  meta.writeBigUInt64LE(BigInt(5), 16);
  meta.writeBigUInt64LE(BigInt(entries.length), 24);
  meta.writeUInt32LE(0x4d54424c, 508);
  fs.writeFileSync(file, Buffer.concat([...out, frame(block(index)), meta]));
  return { blockOffsets };
}
