import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { extname, resolve } from "node:path";
import { chromium } from "playwright";

const dist = resolve("apps/studio-web/dist");
const scope = "/CFDEI_Analysis/";
const wasmRequests = [];
const mime = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".wasm": "application/wasm", ".webmanifest": "application/manifest+json", ".json": "application/json",
  ".svg": "image/svg+xml" };

// Serve the actual production bundle under the same project subpath as GitHub Pages.
// Deterministically deny the first OCCT binary request. No mocked geometry or mesher.
const server = createServer((req, res) => {
  const pathname = new URL(req.url, "http://localhost").pathname;
  if (!pathname.startsWith(scope)) { res.writeHead(404).end(); return; }
  const file = resolve(dist, pathname.slice(scope.length) || "index.html");
  if (!file.startsWith(dist + "/")) { res.writeHead(403).end(); return; }
  const isOcct = /\/assets\/replicad_single[^/]*\.wasm$/.test(pathname);
  if (isOcct) {
    const status = wasmRequests.length === 0 ? 503 : 200;
    wasmRequests.push({ pathname, status });
    if (status === 503) { res.writeHead(503, { "Cache-Control": "no-store" }).end("temporary outage"); return; }
  }
  try {
    if (!statSync(file).isFile()) throw new Error("not file");
    res.setHeader("Content-Type", mime[extname(file)] || "application/octet-stream");
    res.end(readFileSync(file));
  } catch { res.writeHead(404).end(); }
});

await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage",
  "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  // Block SW only for this fault-injection control so both worker fetches reach the server.
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(180_000);
  await page.goto(`http://127.0.0.1:${server.address().port}${scope}`);
  await page.getByRole("button", { name: "Piping (EI)", exact: true }).click();
  await page.getByRole("button", { name: "SBC / TW (M1)", exact: true }).click();
  await page.getByRole("button", { name: "Generate conceptual 3D SBC (review bore / mass / BC)", exact: true }).click();
  await page.getByRole("button", { name: "Mesh", exact: true }).click();
  await page.getByText(/Mesh preview: [\d,]+ TET10 elems/).waitFor();
  const body = await page.locator("body").innerText();
  const audit = body.match(/Elems:\s*([\d,]+)\s*·\s*Nodes:\s*([\d,]+)/);
  assert(audit && Number(audit[1].replaceAll(",", "")) > 0 && Number(audit[2].replaceAll(",", "")) > 0, "nonempty real Tet10 mesh required");
  assert.match(body, /Inv:\s*0\b/);
  assert(!body.includes("OCCT WASM unavailable"));
  assert(wasmRequests.length >= 2, "the browser must exercise the retry");
  assert.equal(wasmRequests[0].status, 503);
  assert.equal(wasmRequests[1].status, 200);
  assert.equal(wasmRequests[0].pathname, wasmRequests[1].pathname);
  console.log(JSON.stringify({ wasmRequests, elements: audit[1], nodes: audit[2], inverted: 0 }, null, 2));
} finally {
  await browser.close();
  server.close();
}
