import type { OpenFoamCaseBundle } from "@g3d/core-contracts";

function writeAscii(buf: Uint8Array, offset: number, text: string, maxLen: number): void {
  const bytes = new TextEncoder().encode(text);
  const len = Math.min(bytes.length, maxLen);
  for (let i = 0; i < len; i += 1) buf[offset + i] = bytes[i];
}

function writeOctal(buf: Uint8Array, offset: number, value: number, width: number): void {
  const str = Math.max(0, Math.floor(value)).toString(8).padStart(width - 1, "0");
  writeAscii(buf, offset, str.slice(-(width - 1)), width - 1);
  buf[offset + width - 1] = 0;
}

/**
 * Pure zero-dependency POSIX ustar (.tar) archive packer for OpenFOAM case directories.
 * Compatible with `tar -xf <case>.tar` on Linux, macOS, WSL2, and Windows 11.
 */
export function packOpenFoamCaseToTar(bundle: OpenFoamCaseBundle): Uint8Array {
  const encoder = new TextEncoder();
  const rootPrefix = bundle.caseName.replace(/[^A-Za-z0-9_-]/g, "_") || "openfoam_case";
  const blocks: Uint8Array[] = [];

  for (const file of bundle.files) {
    const contentBytes = encoder.encode(file.content);
    const fullName = `${rootPrefix}/${file.path.replace(/^\/+/, "")}`;
    if(encoder.encode(fullName).length>100||file.path.split(/[\\/]/).includes(".."))throw Error("Invalid or overlong case path.");
    const isExec = file.path === "Allrun";

    const header = new Uint8Array(512);
    writeAscii(header, 0, fullName, 100);
    writeOctal(header, 100, isExec ? 0o755 : 0o644, 8);
    writeOctal(header, 108, 0, 8);
    writeOctal(header, 116, 0, 8);
    writeOctal(header, 124, contentBytes.byteLength, 12);
    writeOctal(header, 136, 0, 12);

    // Checksum placeholder = 8 ASCII spaces (0x20)
    for (let i = 148; i < 156; i += 1) header[i] = 0x20;
    header[156] = 0x30; // '0' regular file
    writeAscii(header, 257, "ustar\0", 6);
    writeAscii(header, 263, "00", 2);

    let checksum = 0;
    for (let i = 0; i < 512; i += 1) checksum += header[i];
    const chkStr = checksum.toString(8).padStart(6, "0");
    writeAscii(header, 148, chkStr, 6);
    header[154] = 0;
    header[155] = 0x20;

    blocks.push(header);
    if (contentBytes.byteLength > 0) {
      const paddedLen = Math.ceil(contentBytes.byteLength / 512) * 512;
      const body = new Uint8Array(paddedLen);
      body.set(contentBytes, 0);
      blocks.push(body);
    }
  }

  // Two 512-byte zero blocks terminate a valid POSIX tar archive
  blocks.push(new Uint8Array(1024));

  const totalBytes = blocks.reduce((acc, b) => acc + b.byteLength, 0);
  const archive = new Uint8Array(totalBytes);
  let cursor = 0;
  for (const b of blocks) {
    archive.set(b, cursor);
    cursor += b.byteLength;
  }
  return archive;
}
