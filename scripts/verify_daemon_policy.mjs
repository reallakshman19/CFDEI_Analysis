import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {OPENFOAM_EXEC_SCRIPT} from "../services/openfoam-daemon/foamRunner.mjs";
import {randomBytes,createHash} from "node:crypto";
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {daemonPolicy,validateSubmission} from "../services/openfoam-daemon/daemonPolicy.mjs";
import {extractTarSafely,packDirectoryToTar} from "../services/openfoam-daemon/tarExtractor.mjs";
const token=randomBytes(32).toString("base64url"),archive=Buffer.from("qualified case"),sha=createHash("sha256").update(archive).digest("hex");
const env={OPENFOAM_DAEMON_TOKEN:token,OPENFOAM_DAEMON_TRUSTED_SHA256:sha,OPENFOAM_DAEMON_ORIGINS:"http://127.0.0.1:4213"};
const p=daemonPolicy(env),base={host:"127.0.0.1:7842","x-daemon-token":token,origin:"http://127.0.0.1:4213"};
assert.equal(p.authorize(base),200);assert.equal(p.authorize({...base,"x-daemon-token":"wrong"}),401);assert.equal(p.authorize({...base,origin:"https://untrusted.invalid"}),403);assert.equal(p.authorize({...base,host:"untrusted.invalid:7842"}),403);
assert(p.trustedArchive(archive));assert(!p.trustedArchive(Buffer.from("different case")));
assert.throws(()=>daemonPolicy({...env,OPENFOAM_DAEMON_HOST:"0.0.0.0"}));
assert.throws(()=>daemonPolicy({...env,OPENFOAM_DAEMON_TOKEN:""}));
const hdr={"x-case-name":"test_case","x-solver":"simpleFoam","x-num-procs":"1","x-mock-mode":"0"};
assert.equal(validateSubmission(hdr).numProcs,1);for(const delta of [{"x-num-procs":"2.5"},{"x-num-procs":"100"},{"x-solver":"arbitrary"},{"x-case-name":"../unsafe"},{"x-mock-mode":"yes"}])assert.throws(()=>validateSubmission({...hdr,...delta}));
const root=mkdtempSync(join(process.env.OPENFOAM_TEST_ROOT||process.cwd(),"daemon-policy-"));mkdirSync(join(root,"in"));writeFileSync(join(root,"in","case.txt"),"owned payload");
const tar=packDirectoryToTar(join(root,"in"),"case");extractTarSafely(tar,join(root,"out"));assert.equal(readFileSync(join(root,"out","case","case.txt"),"utf8"),"owned payload");
const bad=Uint8Array.from(tar);bad[0]^=1;assert.throws(()=>extractTarSafely(bad,join(root,"bad")),/checksum/);
console.log("PASS authenticated host/origin, exact archive identity, resource bounds, ustar roundtrip and corrupt header refusal (no live execution)");

// The real OpenFOAM startup script must not see solver argv as configuration input.
if(process.platform!=="win32"){
 const rc=join(root,"foamrc.sh");writeFileSync(rc,'[ "$#" -eq 0 ] || return 76\nexport FOAM_TEST_MARKER=ready\n');
 const t=spawnSync("bash",["-c",OPENFOAM_EXEC_SCRIPT,"foam",rc,"printf","%s","argument with spaces"],{encoding:"utf8"});
 assert.equal(t.status,0);assert.equal(t.stdout,"argument with spaces");
 console.log("PASS OpenFOAM setup receives zero arguments; exact solver argv preserved.");
}
