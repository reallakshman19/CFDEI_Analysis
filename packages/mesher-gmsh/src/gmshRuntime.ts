export interface GmshEmscriptenFs {
  writeFile(path: string, data: Uint8Array | string): void;
  readFile(path: string): Uint8Array;
  unlink(path: string): void;
}

export interface GmshApi {
  FS: GmshEmscriptenFs;
  initialize(readConfigFiles?: boolean, run?: boolean): void;
  finalize(): void;
  clear(): void;
  write(filename: string): void;
  option: { setNumber(name: string, value: number): void };
  model: {
    add(name: string): void;
    remove(): void;
    getEntities(dim?: number): { dimTags: number[] };
    getBoundary(
      dimTags: ReadonlyArray<number>,
      combined?: boolean,
      oriented?: boolean,
      recursive?: boolean
    ): { outDimTags: number[] };
    getBoundingBox(
      dim: number,
      tag: number
    ): { xmin: number; ymin: number; zmin: number; xmax: number; ymax: number; zmax: number };
    addPhysicalGroup(dim: number, tags: number[], tag?: number, name?: string): number;
    occ: {
      importShapes(filename: string, highestDimOnly?: boolean, format?: string): { outDimTags: number[] };
      fragment(
        objectDimTags: ReadonlyArray<number>,
        toolDimTags: ReadonlyArray<number>,
        tag?: number,
        removeObject?: boolean,
        removeTool?: boolean
      ): { outDimTags: number[]; outDimTagsMap: number[][] };
      healShapes(
        dimTags?: number[],
        tolerance?: number,
        fixDegenerated?: boolean,
        fixSmallEdges?: boolean,
        fixSmallFaces?: boolean,
        sewFaces?: boolean,
        makeSolids?: boolean
      ): { outDimTags: number[] };
      synchronize(): void;
      getMass(dim: number, tag: number): { mass: number };
      getCenterOfMass(dim: number, tag: number): { x: number; y: number; z: number };
    };
    mesh: {
      field: {
        add(fieldType: string, tag?: number): number;
        remove(tag: number): void;
        list(): { tags: number[] };
        setNumber(tag: number, option: string, value: number): void;
        setNumbers(tag: number, option: string, values: number[]): void;
        setAsBackgroundMesh(tag: number): void;
      };
      clear(dimTags?: number[]): void;
      generate(dim: number): void;
      setOrder(order: number): void;
      optimize(method?: string, force?: boolean, niter?: number, dimTags?: number[], quality?: number): void;
      setRecombine(dim: number, tag: number, angle?: number): void;
      recombine(): void;
      setOutwardOrientation(tag: number): void;
      getNodes(
        dim?: number,
        tag?: number,
        includeBoundary?: boolean,
        returnParametricCoord?: boolean
      ): { nodeTags: number[]; coord: number[]; parametricCoord: number[] };
      getElements(
        dim?: number,
        tag?: number
      ): { elementTypes: number[]; elementTags: number[][]; nodeTags: number[][] };
    };
  };
}

let gmshPromise: Promise<GmshApi> | null = null;
let gmshCached: GmshApi | null = null;
let initialized = false;

export function resolveSafeThreadCount(): number {
  const canUseThreads =
    typeof SharedArrayBuffer !== "undefined" &&
    (typeof globalThis.crossOriginIsolated === "boolean" ? globalThis.crossOriginIsolated : false);
  if (!canUseThreads) return 1;
  const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 4 : 4;
  return Math.max(1, Math.min(cores, 8));
}

export async function loadGmshWasm(): Promise<GmshApi> {
  if (gmshCached && initialized) return gmshCached;
  if (!gmshPromise) {
    gmshPromise = (async () => {
      const mod: Record<string, unknown> = await import("@loumalouomega/gmsh-wasm");
      const factory = (mod.default ?? mod.createGmsh ?? mod.initGmsh) as
        | ((opts?: Record<string, unknown>) => Promise<GmshApi>)
        | undefined;
      if (typeof factory !== "function") {
        throw new Error("Gmsh WASM factory export not found in @loumalouomega/gmsh-wasm.");
      }
      const instance = await factory();
      instance.initialize();
      instance.option.setNumber("General.Terminal", 0);
      instance.option.setNumber("General.NumThreads", resolveSafeThreadCount());
      gmshCached = instance;
      initialized = true;
      return instance;
    })().catch((err) => { gmshPromise = null; throw err; });
  }
  return gmshPromise;
}

export function disposeGmshWasm(): void {
  if (gmshCached && initialized) {
    try { gmshCached.clear(); gmshCached.finalize(); } catch { /* ignore */ }
  }
  gmshCached = null;
  gmshPromise = null;
  initialized = false;
}
