import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import {createHash,randomUUID} from "node:crypto";
import {daemonPolicy,validateSubmission} from "./daemonPolicy.mjs";
import { join } from "node:path";
import { detectOpenFoamInstall, runMockOpenFoamPipeline, runRealOpenFoamPipeline } from "./foamRunner.mjs";
import { extractTarSafely, packDirectoryToTar } from "./tarExtractor.mjs";

const policy=daemonPolicy();
const {host:HOST,port:PORT}=policy;
const FORCE_MOCK = process.argv.includes("--mock") || process.env.OPENFOAM_DAEMON_MOCK === "1";
const WORK_ROOT = process.env.OPENFOAM_WORK_ROOT || join(os.tmpdir(), "g3d-openfoam-jobs");
mkdirSync(WORK_ROOT, { recursive: true });
const foamInfo = detectOpenFoamInstall();
const jobs = new Map();

function applyCors(res,origin) {
  if(origin&&policy.origins.has(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");}
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Case-Name, X-Solver, X-Num-Procs, X-Mock-Mode, X-Daemon-Token");
  // Required so browser tabs running with COOP/COEP cross-origin isolation can fetch localhost cleanly
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
}

function sendJson(res, status, obj) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
}

function readRawBody(req, maxBytes = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (c) => {
      total += c.byteLength;
      if (total > maxBytes) { req.destroy(); reject(new Error("Upload exceeds 64 MB limit.")); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function resolveExtractedCaseDir(jobRoot) {
  if (existsSync(join(jobRoot, "system/controlDict"))) return jobRoot;
  for (const entry of readdirSync(jobRoot)) {
    const sub = join(jobRoot, entry);
    if (statSync(sub).isDirectory() && existsSync(join(sub, "system/controlDict"))) return sub;
  }
  return jobRoot;
}

const server = http.createServer(async (req, res) => {
  const origin=req.headers.origin;
  applyCors(res,origin);
  if (req.method === "OPTIONS") {if(!origin||!policy.origins.has(origin))return sendJson(res,403,{error:"Origin not authorized."});res.writeHead(204);res.end();return;}
  const auth=policy.authorize(req.headers);if(auth!==200)return sendJson(res,auth,{error:"Local daemon authorization required."});

  const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
  const path = url.pathname;

  try {
    if (req.method === "GET" && path === "/api/health") {
      return sendJson(res, 200, {
        ok: true,
        daemonVersion: "4.0.0",
        platform: `${os.platform()}-${os.arch()}`,
        cpuCount: os.cpus().length,
        openFoamDetected: foamInfo.detected,
        openFoamVersion: foamInfo.version,
        openFoamBashrc: null,
        mockMode: FORCE_MOCK,
        activeJobs: [...jobs.values()].filter((j) => !["completed", "failed", "cancelled"].includes(j.stage)).length,
      });
    }

    if (req.method === "POST" && path === "/api/jobs") {
      let inputs;
      try{inputs=validateSubmission(req.headers);}catch(err){return sendJson(res,400,{error:err.message});}
      const {caseName,solver,numProcs,reqMock}=inputs;
      if([...jobs.values()].some(j=>!["completed","failed","cancelled"].includes(j.stage)))return sendJson(res,429,{error:"One active job at a time."});
      if(jobs.size>=20)return sendJson(res,429,{error:"Local daemon job limit reached. Restart explicitly."});
      if(!reqMock&&typeof process.getuid==="function"&&process.getuid()===0)return sendJson(res,403,{error:"Live solver must run unprivileged."});
      if(!reqMock&&(FORCE_MOCK||!foamInfo.detected))return sendJson(res,503,{error:"Real OpenFOAM unavailable. No implicit mock fallback."});
      const tarBuf=await readRawBody(req);
      if([...jobs.values()].some(j=>!["completed","failed","cancelled"].includes(j.stage)))return sendJson(res,429,{error:"One active job at a time."});
      if(jobs.size>=20)return sendJson(res,429,{error:"Local daemon job limit reached."});
      if(!reqMock&&!policy.trustedArchive(tarBuf))return sendJson(res,403,{error:"Real solve requires an owner-approved exact case SHA-256 on the local daemon."});
      const jobId="job_"+randomUUID();
      const jobRoot = join(WORK_ROOT, jobId);

      extractTarSafely(tarBuf, jobRoot);
      const caseDir = resolveExtractedCaseDir(jobRoot);

      const job = {
        jobId, caseName, solver, numProcs, caseDir, stage: "queued",mode:reqMock?"mock":"real",caseSha256:createHash("sha256").update(tarBuf).digest("hex"),
        events: [], listeners: new Set(), slicePath: null, cancelFn: null,
      };
      jobs.set(jobId, job);

      const emit = (ev) => {
        job.events.push(ev);
        if (job.events.length > 2000) job.events.shift();
        const frame = `data: ${JSON.stringify(ev)}\n\n`;
        for (const listener of job.listeners) listener(frame, ev.type === "done" || ev.type === "error");
      };

      const useMock = reqMock;
      const runner = useMock
        ? runMockOpenFoamPipeline(job, emit)
        : runRealOpenFoamPipeline(job, foamInfo.bashrc, emit);
      job.cancelFn = runner.cancel;

      return sendJson(res, 201, { jobId, caseName, stage: job.stage,mode:job.mode,caseSha256:job.caseSha256 });
    }

    const m = /^\/api\/jobs\/([^/]+)(\/[a-z]+)?$/.exec(path);
    if (m) {
      const job = jobs.get(decodeURIComponent(m[1]));
      if (!job) return sendJson(res, 404, { error: "Job not found." });
      const sub = m[2] || "";

      if (req.method === "GET" && sub === "") {
        return sendJson(res, 200, { jobId: job.jobId, caseName: job.caseName, stage: job.stage, mode:job.mode,caseSha256:job.caseSha256,hasSlice: Boolean(job.slicePath) });
      }

      if (req.method === "GET" && sub === "/stream") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        for (const ev of job.events) res.write(`data: ${JSON.stringify(ev)}\n\n`);
        if (["completed", "failed", "cancelled"].includes(job.stage)) { res.end(); return; }
        const onFrame = (frame, isEnd) => {
          res.write(frame);
          if (isEnd) { job.listeners.delete(onFrame); res.end(); }
        };
        job.listeners.add(onFrame);
        req.on("close", () => job.listeners.delete(onFrame));
        return;
      }

      if (req.method === "POST" && sub === "/cancel") {
        job.cancelFn?.();
        return sendJson(res, 200, { ok: true, stage: job.stage });
      }

      if (req.method === "GET" && sub === "/slice") {
        if (!job.slicePath || !existsSync(job.slicePath)) return sendJson(res, 404, { error: "No VTK slice available yet." });
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(readFileSync(job.slicePath, "utf-8"));
        return;
      }

      if (req.method === "GET" && sub === "/archive") {
        if(!["completed","failed","cancelled"].includes(job.stage))return sendJson(res,409,{error:"Job still active."});
        const tar = packDirectoryToTar(job.caseDir, `${job.caseName}_solved`);
        res.writeHead(200, {
          "Content-Type": "application/x-tar",
          "Content-Disposition": `attachment; filename="${job.caseName}_solved.tar"`,
        });
        res.end(tar);
        return;
      }
    }

    sendJson(res, 404, { error: "Endpoint not found." });
  } catch (err) {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`==> OpenFOAM Local Daemon v4.0.0 listening on http://${HOST}:${PORT}`);
  console.log(`    OpenFOAM: ${foamInfo.version}${foamInfo.bashrc ? ` (${foamInfo.bashrc})` : ""}`);
  console.log(`    Mode:     ${FORCE_MOCK || !foamInfo.detected ? "MOCK DRY-RUN (install OpenFOAM in WSL2 for real RANS)" : "LIVE OPENFOAM"}`);
  console.log(`    Workdir:  ${WORK_ROOT}`);
});
