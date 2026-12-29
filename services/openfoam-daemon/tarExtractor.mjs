import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, normalize, relative, resolve, sep } from "node:path";

/**
 * Pure zero-dependency POSIX ustar .tar extractor with strict sandbox path validation.
 * Rejects absolute paths, `..` traversal, symlinks, and device nodes.
 */
export function extractTarSafely(tarBuffer, destDir) {
  const buf = tarBuffer instanceof Uint8Array ? tarBuffer : new Uint8Array(tarBuffer);
  const absDest = resolve(destDir);
  mkdirSync(absDest, { recursive: true });

  const decoder = new TextDecoder("utf-8");
  const extractedPaths = [];
  let offset = 0;
  let entries=0;const seen=new Set();

  while (offset + 512 <= buf.byteLength) {
    const header = buf.subarray(offset, offset + 512);
    // Check for two zero blocks (end-of-archive)
    let allZero = true;
    for (let i = 0; i < 512; i += 1) {
      if (header[i] !== 0) { allZero = false; break; }
    }
    if (allZero) break;

    if(++entries>2048)throw Error("Archive entry limit exceeded.");
    const checksum=header.reduce((sum,v,i)=>sum+(i>=148&&i<156?32:v),0);const expected=Number.parseInt(decoder.decode(header.subarray(148,156)).replace(/\0.*$/,"").trim(),8);if(checksum!==expected)throw Error("Invalid ustar checksum.");
    const rawName = decoder.decode(header.subarray(0, 100)).replace(/\0.*$/, "").trim();
    const rawPrefix = decoder.decode(header.subarray(345, 500)).replace(/\0.*$/, "").trim();
    const fullRel = rawPrefix ? `${rawPrefix}/${rawName}` : rawName;

    const sizeOct = decoder.decode(header.subarray(124, 136)).replace(/\0.*$/, "").trim();
    const typeFlag = String.fromCharCode(header[156] || 48);

    const fileSize = sizeOct ? Number.parseInt(sizeOct, 8) : 0;

    offset += 512;

    if (!Number.isFinite(fileSize) || fileSize < 0 || offset + fileSize > buf.byteLength) {
      throw new Error(`Corrupt tar entry size for "${fullRel}".`);
    }

    // Strict sandbox path check: forbid absolute paths, Windows drives, or parent traversal
    if (
      !fullRel ||
      fullRel.startsWith("/") ||
      fullRel.startsWith("\\") ||
      /^[A-Za-z]:/.test(fullRel) ||
      fullRel.split(/[\\/]/).includes("..")
    ) {
      throw new Error(`Rejected unsafe tar entry path: "${fullRel}".`);
    }

    const normRel = normalize(fullRel).replace(/^(\.[\\/])+/, "");
    if(seen.has(normRel))throw Error("Duplicate archive entry.");seen.add(normRel);
    const absTarget = resolve(absDest, normRel);
    if (absTarget !== absDest && !absTarget.startsWith(absDest + sep)) {
      throw new Error(`Tar path escaped sandbox directory: "${fullRel}".`);
    }

    if (typeFlag === "5") {
      mkdirSync(absTarget, { recursive: true });
    } else if (typeFlag === "0" || typeFlag === "\0") {
      mkdirSync(dirname(absTarget), { recursive: true });
      const content = buf.subarray(offset, offset + fileSize);
      writeFileSync(absTarget, content,{flag:"wx",mode:0o644});
      extractedPaths.push(normRel.replaceAll("\\", "/"));
    } else {
      throw new Error(`Unsupported or unsafe tar entry type "${typeFlag}" for "${fullRel}".`);
    }

    const padded = Math.ceil(fileSize / 512) * 512;
    offset += padded;
  }

  return extractedPaths;
}

function writeAscii(buf, off, str, maxLen) {
  const bytes = new TextEncoder().encode(str);
  const len = Math.min(bytes.length, maxLen);
  for (let i = 0; i < len; i += 1) buf[off + i] = bytes[i];
}

function writeOctal(buf, off, val, width) {
  const s = Math.max(0, Math.floor(val)).toString(8).padStart(width - 1, "0");
  writeAscii(buf, off, s.slice(-(width - 1)), width - 1);
  buf[off + width - 1] = 0;
}

/** Packs a directory tree on disk back into a valid POSIX ustar .tar Uint8Array for ParaView download. */
export function packDirectoryToTar(rootDir, archivePrefix = "solved_case") {
  const absRoot = resolve(rootDir);
  const blocks = [];let bytes=0;

  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const st = lstatSync(full);
      if(st.isSymbolicLink())throw Error("Archive refuses symbolic links.");
      if (st.isDirectory()) {
        if (entry.startsWith("processor")) continue; // Skip MPI decomposed folders if reconstructed
        walk(full);
      } else if (st.isFile()) {
        const rel = relative(absRoot, full).replaceAll("\\", "/");
        const tarName = `${archivePrefix}/${rel}`;if(new TextEncoder().encode(tarName).length>100)throw Error("Archive path exceeds ustar name limit.");
        bytes+=st.size;if(bytes>128*1024*1024)throw Error("Solved archive exceeds 128 MB.");
        const data = readFileSync(full);
        const hdr = new Uint8Array(512);
        writeAscii(hdr, 0, tarName, 100);
        writeOctal(hdr, 100, (st.mode & 0o111) ? 0o755 : 0o644, 8);
        writeOctal(hdr, 108, 0, 8);
        writeOctal(hdr, 116, 0, 8);
        writeOctal(hdr, 124, data.byteLength, 12);
        writeOctal(hdr, 136, Math.floor(st.mtimeMs / 1000), 12);
        for (let i = 148; i < 156; i += 1) hdr[i] = 0x20;
        hdr[156] = 0x30;
        writeAscii(hdr, 257, "ustar\0", 6);
        writeAscii(hdr, 263, "00", 2);
        let chk = 0;
        for (let i = 0; i < 512; i += 1) chk += hdr[i];
        writeAscii(hdr, 148, chk.toString(8).padStart(6, "0"), 6);
        hdr[154] = 0;
        hdr[155] = 0x20;
        blocks.push(hdr);
        if (data.byteLength > 0) {
          const pad = Math.ceil(data.byteLength / 512) * 512;
          const body = new Uint8Array(pad);
          body.set(data, 0);
          blocks.push(body);
        }
      }
    }
  };

  walk(absRoot);
  blocks.push(new Uint8Array(1024));
  const total = blocks.reduce((acc, b) => acc + b.byteLength, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const b of blocks) { out.set(b, cursor); cursor += b.byteLength; }
  return out;
}
