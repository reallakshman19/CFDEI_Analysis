import { describe, expect, it, vi } from "vitest";
import { loadOcctWasm } from "../../../packages/kernel-occt/src/occtWasmLoader";

const url = "https://example.test/CFDEI_Analysis/assets/replicad_single-TestHash.wasm";
const bytes = [0x00, 0x61, 0x73, 0x6d, 1, 0, 0, 0];
const wasm = () => new Response(Uint8Array.from(bytes));
const mockFetch = () => vi.fn<typeof fetch>();

describe("OCCT fingerprinted WASM loader", () => {
  it("uses the normal exact asset on a cold successful request", async () => {
    const fetch = mockFetch().mockResolvedValueOnce(wasm());
    expect(Array.from(await loadOcctWasm(url, fetch))).toEqual(bytes);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({ cache: "default" }));
  });

  it("recovers from Failed to fetch using the same asset and a cache-bypassing retry", async () => {
    const fetch = mockFetch().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(wasm());
    expect(Array.from(await loadOcctWasm(url, fetch))).toEqual(bytes);
    expect(fetch.mock.calls.map(([u, options]) => [u, options?.cache])).toEqual([
      [url, "default"], [url, "reload"],
    ]);
  });

  it("retries a transient HTTP failure without substituting another binary", async () => {
    const fetch = mockFetch().mockResolvedValueOnce(new Response("unavailable", { status: 503 })).mockResolvedValueOnce(wasm());
    await expect(loadOcctWasm(url, fetch)).resolves.toEqual(Uint8Array.from(bytes));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("rejects HTML or truncated responses rather than passing them into OCCT", async () => {
    const fetch = mockFetch().mockResolvedValueOnce(new Response("<html>old shell</html>"))
      .mockResolvedValueOnce(new Response(Uint8Array.from(bytes.slice(0, 4))));
    await expect(loadOcctWasm(url, fetch)).rejects.toThrow(/not a WebAssembly v1 binary/);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("reports both failure causes, exact asset URL and recovery guidance, then permits a new attempt", async () => {
    const fetch = mockFetch().mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(new Response(null, { status: 404 })).mockResolvedValueOnce(wasm());
    await expect(loadOcctWasm(url, fetch)).rejects.toThrow(
      `OCCT WASM unavailable after 2 attempts (${url}): default: Failed to fetch; reload: HTTP 404. Save your work`
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    await expect(loadOcctWasm(url, fetch)).resolves.toEqual(Uint8Array.from(bytes));
  });
});
