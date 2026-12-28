import type { UxmlAxisContract, UxmlDiagnostic, Vec3 } from "@g3d/core-contracts";

export const UXML_SCHEMA = "uxml-topology-v1";
export const AUTHORED_UXML_SCHEMA = "CFDEI-piping-authoring/2";
export const UXML_PROFILE = "UXML-TOPOLOGY-FULL";
export const MAX_UXML_BYTES = 16 * 1024 * 1024;

export const UXML_SECTIONS = [
  "Sources",
  "Mappings",
  "Pipelines",
  "Components",
  "Anchors",
  "Ports",
  "Segments",
  "Supports",
  "TopologyHints",
  "RayEvidence",
  "LossContract",
  "Diagnostics",
] as const;

export type UxmlSectionTag = (typeof UXML_SECTIONS)[number];
export type RawRecord = Record<string, unknown>;

export interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}

export interface PointMm {
  x: number;
  y: number;
  z: number;
}

export interface ParsedUxmlDocument {
  schemaVersion: string;
  profile: string;
  header: RawRecord;
  units: RawRecord;
  adapter: RawRecord;
  axes: UxmlAxisContract;
  unitScaleToM: number;
  pressureScaleToPa: number;
  sources: RawRecord[];
  mappings: RawRecord[];
  pipelines: RawRecord[];
  components: RawRecord[];
  anchors: RawRecord[];
  ports: RawRecord[];
  segments: RawRecord[];
  supports: RawRecord[];
  topologyHints: RawRecord[];
  rayEvidence: RawRecord[];
  lossContract: RawRecord[];
  diagnostics: RawRecord[];
  unknownXml: string[];
  exportLocks: string[];
}

export const rec = (v: unknown): RawRecord =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as RawRecord) : {};

export const numOrNull = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
};

export const strVal = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));

function unescapeXml(raw: string): string {
  return raw.replace(/&(quot|apos|lt|gt|amp|#(\d+)|#x([0-9a-fA-F]+));/g, (_, entity, dec, hex) => {
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "amp") return "&";
    if (dec) return String.fromCodePoint(Number.parseInt(dec, 10));
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    return _;
  });
}

export function checkedJsonParse(text: string): unknown {
  if (/["'](__proto__|constructor|prototype)["']\s*:/.test(text)) {
    throw new Error("Unsafe prototype key rejected in UXML JSON payload.");
  }
  const value: unknown = JSON.parse(text);
  const stack: Array<[unknown, number]> = [[value, 0]];
  let visited = 0;
  while (stack.length) {
    const [cur, depth] = stack.pop()!;
    if (depth > 64 || ++visited > 1_000_000) {
      throw new Error("UXML JSON payload exceeds nesting or size bounds.");
    }
    if (typeof cur === "number" && !Number.isFinite(cur)) {
      throw new Error("UXML JSON contains non-finite numeric value.");
    }
    if (!cur || typeof cur !== "object") continue;
    if (Array.isArray(cur)) {
      for (const item of cur) stack.push([item, depth + 1]);
    } else {
      for (const key of Object.getOwnPropertyNames(cur)) {
        if (key === "__proto__" || key === "constructor" || key === "prototype") {
          throw new Error(`Unsafe prototype key "${key}" rejected in UXML payload.`);
        }
        stack.push([(cur as RawRecord)[key], depth + 1]);
      }
    }
  }
  return value;
}

/** Strict zero-dependency XML tree parser safe across Browser, WebWorker, and Node Vitest. */
export function parseXmlElementTree(rawText: string): XmlNode {
  const xmlText = rawText.replace(/^\uFEFF/, "").trim();
  if (!xmlText) throw new Error("Empty XML/UXML document.");
  if (new TextEncoder().encode(xmlText).byteLength > MAX_UXML_BYTES) {
    throw new Error("UXML document exceeds 16 MiB size limit.");
  }
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error("DTD and ENTITY declarations are forbidden for security.");
  }
  const clean = xmlText.replace(/<!--[\s\S]*?-->/g, "").replace(/<\?[\s\S]*?\?>/g, "").trim();
  const stack: XmlNode[] = [];
  let root: XmlNode | null = null;
  let pos = 0;

  while (pos < clean.length) {
    const lt = clean.indexOf("<", pos);
    if (lt < 0) break;
    if (lt > pos && clean.slice(pos, lt).trim()) {
      throw new Error("Unexpected bare character data in structured UXML document.");
    }
    const gt = findTagClose(clean, lt + 1);
    if (gt < 0) throw new Error("Malformed unclosed XML tag.");
    const token = clean.slice(lt + 1, gt).trim();
    pos = gt + 1;

    if (!token) throw new Error("Empty XML tag encountered.");
    if (token.startsWith("/")) {
      const closeTag = token.slice(1).trim();
      const popped = stack.pop();
      if (!popped || popped.tag !== closeTag) {
        throw new Error(`Mismatched closing tag </${closeTag}>.`);
      }
      continue;
    }

    const selfClosing = token.endsWith("/");
    const inner = selfClosing ? token.slice(0, -1).trim() : token;
    const spaceIdx = inner.search(/[\s]/);
    const tag = spaceIdx < 0 ? inner : inner.slice(0, spaceIdx);
    if (!/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(tag)) {
      throw new Error(`Invalid XML tag name "${tag}".`);
    }
    const attrs = spaceIdx < 0 ? {} : parseTagAttributes(inner.slice(spaceIdx));
    const node: XmlNode = { tag, attrs, children: [] };
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else {
      if (root) throw new Error("Multiple XML root elements found.");
      root = node;
    }
    if (!selfClosing) stack.push(node);
  }

  if (stack.length > 0 || !root) {
    throw new Error("Incomplete or unclosed XML document structure.");
  }
  return root;
}

function findTagClose(text: string, start: number): number {
  let quote: string | null = null;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ">") {
      return i;
    }
  }
  return -1;
}

function parseTagAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([A-Za-z_][A-Za-z0-9_.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  let lastEnd = 0;
  while ((match = attrRe.exec(raw)) !== null) {
    const gap = raw.slice(lastEnd, match.index).trim();
    if (gap) throw new Error(`Malformed XML attributes near "${gap}".`);
    const [, key, dq, sq] = match;
    if (key.startsWith("xmlns")) {
      throw new Error("Unnamespaced UXML required; XML namespaces are not permitted.");
    }
    attrs[key] = unescapeXml(dq ?? sq ?? "");
    lastEnd = attrRe.lastIndex;
  }
  if (raw.slice(lastEnd).trim()) {
    throw new Error(`Trailing malformed attribute text "${raw.slice(lastEnd).trim()}".`);
  }
  return attrs;
}

function parseSingleDataAttr(node: XmlNode): RawRecord {
  const keys = Object.keys(node.attrs);
  if (keys.length !== 1 || keys[0] !== "data") {
    throw new Error(`<${node.tag}> must declare a single data="..." JSON attribute.`);
  }
  const parsed = checkedJsonParse(node.attrs.data);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`<${node.tag}> data attribute must decode to a JSON object.`);
  }
  return parsed as RawRecord;
}

export function decodeRawUxml(root: XmlNode): ParsedUxmlDocument {
  const schemaVersion = root.attrs.schemaVersion ?? "";
  const profile = root.attrs.profile ?? "";
  if (root.tag !== "UXML" || schemaVersion !== UXML_SCHEMA || profile !== UXML_PROFILE) {
    throw new Error(`Unsupported UXML root/schema "${root.tag}" (${schemaVersion}/${profile}).`);
  }

  let header: RawRecord | null = null;
  let units: RawRecord | null = null;
  let adapter: RawRecord | null = null;
  const sectionBuckets = new Map<UxmlSectionTag, RawRecord[]>();
  const unknownXml: string[] = [];

  for (const child of root.children) {
    if (child.tag === "Header") header = parseSingleDataAttr(child);
    else if (child.tag === "Units") units = parseSingleDataAttr(child);
    else if (child.tag === "Adapter") adapter = parseSingleDataAttr(child);
    else if ((UXML_SECTIONS as readonly string[]).includes(child.tag)) {
      const secTag = child.tag as UxmlSectionTag;
      if (sectionBuckets.has(secTag)) throw new Error(`Duplicate <${secTag}> section.`);
      const items = child.children.map((item) => {
        if (item.tag !== "Item") throw new Error(`Unexpected child <${item.tag}> inside <${secTag}>.`);
        return parseSingleDataAttr(item);
      });
      sectionBuckets.set(secTag, items);
    } else {
      unknownXml.push(child.tag);
    }
  }

  if (!header || !units || !adapter) {
    throw new Error("UXML missing required <Header>, <Units>, or <Adapter> record.");
  }

  const axesRec = rec(header.axes);
  const storedAxes = rec(axesRec.stored);
  const sourceAxes = rec(axesRec.source);
  const storedUnit = strVal(storedAxes.unit || units.coordinates || "mm").toLowerCase();
  const unitScaleToM = storedUnit === "m" ? 1 : storedUnit === "cm" ? 0.01 : storedUnit === "in" ? 0.0254 : 0.001;
  const pressUnit = strVal(units.pressure || "kPa").toLowerCase();
  const pressureScaleToPa = pressUnit === "pa" ? 1 : pressUnit === "bar" || pressUnit === "bara" ? 1e5 : 1000;

  const axes: UxmlAxisContract = {
    version: strVal(axesRec.version || "uxml-axes/1"),
    storedUp: strVal(storedAxes.up || "+Z"),
    storedUnit,
    sourceFormat: strVal(sourceAxes.format) || undefined,
  };

  const getSec = (k: UxmlSectionTag): RawRecord[] => sectionBuckets.get(k) ?? [];
  const exportLocks: string[] = [];
  if (unknownXml.length > 0) exportLocks.push(`Unknown XML sections preserved: ${unknownXml.join(", ")}`);
  if (getSec("TopologyHints").length > 0) exportLocks.push("Populated <TopologyHints> present.");
  if (getSec("RayEvidence").length > 0) exportLocks.push("Populated <RayEvidence> present.");
  if (getSec("LossContract").length > 0) exportLocks.push("Populated <LossContract> present.");

  return {
    schemaVersion,
    profile,
    header,
    units,
    adapter,
    axes,
    unitScaleToM,
    pressureScaleToPa,
    sources: getSec("Sources"),
    mappings: getSec("Mappings"),
    pipelines: getSec("Pipelines"),
    components: getSec("Components"),
    anchors: getSec("Anchors"),
    ports: getSec("Ports"),
    segments: getSec("Segments"),
    supports: getSec("Supports"),
    topologyHints: getSec("TopologyHints"),
    rayEvidence: getSec("RayEvidence"),
    lossContract: getSec("LossContract"),
    diagnostics: getSec("Diagnostics"),
    unknownXml,
    exportLocks,
  };
}

/** Converts stored UXML point (Z-up right-handed mm by default) into Three.js Y-up meters. */
export function uxmlPointToThreeM(p: PointMm, scaleToM: number, storedUp: string): Vec3 {
  if (storedUp.toUpperCase() === "+Y") {
    return [
      Number((p.x * scaleToM).toFixed(4)),
      Number((p.y * scaleToM).toFixed(4)),
      Number((p.z * scaleToM).toFixed(4)),
    ];
  }
  return [
    Number((p.x * scaleToM).toFixed(4)),
    Number((p.z * scaleToM).toFixed(4)),
    Number((-p.y * scaleToM).toFixed(4)),
  ];
}

/** Converts Three.js Y-up meters into stored PSI116 Z-up right-handed millimeters. */
export function threeMToUxmlMm(pos: Vec3): PointMm {
  return {
    x: Number((pos[0] * 1000).toFixed(3)),
    y: Number((-pos[2] * 1000).toFixed(3)),
    z: Number((pos[1] * 1000).toFixed(3)),
  };
}

export function extractDiagnostics(doc: ParsedUxmlDocument): UxmlDiagnostic[] {
  const out: UxmlDiagnostic[] = [];
  for (const d of doc.diagnostics) {
    out.push({
      severity: strVal(d.severity).toLowerCase() === "error" ? "error" : strVal(d.severity).toLowerCase() === "warning" ? "warning" : "info",
      code: strVal(d.code || "SOURCE_DIAG"),
      message: strVal(d.message),
      recordId: strVal(d.recordId) || undefined,
    });
  }
  for (const lock of doc.exportLocks) {
    out.push({ severity: "warning", code: "EXPORT_LOCK", message: lock });
  }
  return out;
}
