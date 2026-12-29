import {createHash,timingSafeEqual} from "node:crypto";
const LOOPBACK=new Set(["127.0.0.1","localhost","::1"]);
export function daemonPolicy(env=process.env){
 const host=env.OPENFOAM_DAEMON_HOST||"127.0.0.1",port=Number(env.OPENFOAM_DAEMON_PORT||7842),token=env.OPENFOAM_DAEMON_TOKEN||"";
 if(!LOOPBACK.has(host)||!Number.isInteger(port)||port<1024||port>65535)throw Error("Daemon must bind a valid loopback port.");
 if(!/^[A-Za-z0-9_-]{43,128}$/.test(token))throw Error("Set OPENFOAM_DAEMON_TOKEN to a random 32-byte or longer base64url value before starting.");
 const origins=new Set((env.OPENFOAM_DAEMON_ORIGINS||"http://127.0.0.1:4213,http://localhost:4213,http://127.0.0.1:5173,http://localhost:5173").split(",").map(x=>x.trim()));
 for(const o of origins){const u=new URL(o);if(u.origin!==o||!["http:","https:"].includes(u.protocol)||(u.protocol==="http:"&&!LOOPBACK.has(u.hostname)))throw Error("Invalid explicit daemon browser origin.");}
 const trusted=new Set((env.OPENFOAM_DAEMON_TRUSTED_SHA256||"").split(",").map(x=>x.trim().toLowerCase()).filter(Boolean));
 if([...trusted].some(x=>!/^[a-f0-9]{64}$/.test(x)))throw Error("Trusted archive SHA-256 entries must be exact digests.");
 const digest=x=>createHash("sha256").update(x).digest();
 const tokenHash=digest(token);
 return {host,port,origins,trusted,authorize(headers){
  const h=String(headers.host||""),origin=headers.origin;
  if(!new Set([`127.0.0.1:${port}`,`localhost:${port}`,`[::1]:${port}`]).has(h))return 403;
  if(origin&&!origins.has(origin))return 403;
  const v=headers["x-daemon-token"];if(typeof v!=="string"||!timingSafeEqual(digest(v),tokenHash))return 401;
  return 200;
 },trustedArchive(bytes){return trusted.has(digest(bytes).toString("hex"));}};
}
export function validateSubmission(headers){
 const solver=String(headers["x-solver"]||""),caseName=String(headers["x-case-name"]||""),numProcs=Number(headers["x-num-procs"]||1),mock=headers["x-mock-mode"];
 if(!/^[A-Za-z0-9_-]{1,64}$/.test(caseName))throw Error("Invalid case name.");
 if(!["simpleFoam","pimpleFoam","buoyantBoussinesqSimpleFoam","rhoPimpleFoam","interFoam"].includes(solver))throw Error("Unsupported solver.");
 if(!Number.isInteger(numProcs)||numProcs<1||numProcs>4)throw Error("Processor count must be an integer from 1 to 4.");
 if(mock!=="0"&&mock!=="1")throw Error("Explicit real or mock mode required.");
 return {solver,caseName,numProcs,reqMock:mock==="1"};
}
