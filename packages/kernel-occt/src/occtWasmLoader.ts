/** Load only the exact Vite-emitted OCCT binary, even after a transient cache/network failure. */
export async function loadOcctWasm(
  url: string,
  fetcher: typeof fetch = globalThis.fetch.bind(globalThis)
): Promise<Uint8Array> {
  const errors: string[] = [];
  for (const cache of ["default", "reload"] as const) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120_000);
    try {
      // The scoped service worker intentionally ignores cache: "reload".
      // Never substitute a different build's binary or silently downgrade the kernel.
      const response = await fetcher(url, { cache, signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      const header = [0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00];
      if (!header.every((byte, index) => bytes[index] === byte)) {
        throw new Error("Response is not a WebAssembly v1 binary");
      }
      return bytes;
    } catch (err) {
      const message = controller.signal.aborted
        ? "Download timed out"
        : err instanceof Error ? err.message : String(err);
      errors.push(`${cache}: ${message}`);
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error(
    `OCCT WASM unavailable after 2 attempts (${url}): ${errors.join("; ")}. ` +
      "Save your work, reload the app and retry. Check that the current deployment assets are reachable."
  );
}
