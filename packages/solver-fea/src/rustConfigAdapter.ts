import type {
  FeaStudySpec,
  Generic3dDocument,
  PhysicalGroupSet,
  TopoEntityRef,
  Vec3,
  VolumeMeshPayload,
} from "@g3d/core-contracts";
import { resolveStudyMaterial } from "./memoryEstimator";

function matchGroups(targets: readonly TopoEntityRef[], groups: readonly PhysicalGroupSet[]): PhysicalGroupSet[] {
  const out: PhysicalGroupSet[] = [];
  const seen = new Set<number>();
  for (const t of targets) {
    const fKey = `face_${t.entityId}`;
    const nfKey = `${t.nodeId}:face_${t.entityId}`;
    const matches=groups.filter(g=>g.name===nfKey||(t.signature&&g.name===t.signature));
    const candidates=matches.length?matches:groups.filter(g=>g.name===fKey||g.tag===t.entityId);
    if(candidates.length===0)throw new Error(`Unresolved analysis target ${t.nodeId}:face_${t.entityId}. Rebind after geometry/mesh change.`);
    if(candidates.length>1)throw new Error(`Ambiguous analysis target ${t.nodeId}:face_${t.entityId}.`);
    for (const g of candidates) {
      if (seen.has(g.tag)) continue;
      if (g.tag === t.entityId || g.name === fKey || g.name === nfKey || (t.signature && g.name === t.signature)) {
        seen.add(g.tag);
        out.push(g);
      }
    }
  }
  return out;
}

function collectSurfaceTris(groups: readonly PhysicalGroupSet[], mesh: VolumeMeshPayload): { surface_tris: number[]; nodes_per_tri: 3 | 6 } {
  const surface_tris: number[] = [];
  let nodes_per_tri: 3 | 6 = 3;
  for (const g of groups) {
    if (g.surfaceTris && g.surfaceTris.length > 0 && g.nodesPerSurfaceTri) {
      nodes_per_tri = g.nodesPerSurfaceTri;
      for (let i = 0; i < g.surfaceTris.length; i += 1) surface_tris.push(g.surfaceTris[i]);
    } else if (g.boundaryTriIds) {
      for (let i = 0; i < g.boundaryTriIds.length; i += 1) {
        const b = g.boundaryTriIds[i] * 3;
        surface_tris.push(mesh.boundaryTriIndices[b], mesh.boundaryTriIndices[b + 1], mesh.boundaryTriIndices[b + 2]);
      }
    }
  }
  return { surface_tris, nodes_per_tri };
}

function estimateGroupNormal(groups: readonly PhysicalGroupSet[], mesh: VolumeMeshPayload): Vec3 {
  let nx = 0, ny = 0, nz = 0;
  for (const g of groups) {
    if (g.averageNormal) {
      nx += g.averageNormal[0]; ny += g.averageNormal[1]; nz += g.averageNormal[2];
    } else if (g.boundaryTriIds) {
      const c = mesh.nodeCoordsF64;
      for (let i = 0; i < g.boundaryTriIds.length; i += 1) {
        const b = g.boundaryTriIds[i] * 3;
        const p0 = mesh.boundaryTriIndices[b] * 3, p1 = mesh.boundaryTriIndices[b + 1] * 3, p2 = mesh.boundaryTriIndices[b + 2] * 3;
        const ux = c[p1] - c[p0], uy = c[p1 + 1] - c[p0 + 1], uz = c[p1 + 2] - c[p0 + 2];
        const vx = c[p2] - c[p0], vy = c[p2 + 1] - c[p0 + 1], vz = c[p2 + 2] - c[p0 + 2];
        nx += uy * vz - uz * vy; ny += uz * vx - ux * vz; nz += ux * vy - uy * vx;
      }
    }
  }
  const len = Math.hypot(nx, ny, nz);
  return len > 1e-12 ? [nx / len, ny / len, nz / len] : [0, 1, 0];
}

function buildConstraintsList(study: FeaStudySpec, mesh: VolumeMeshPayload): unknown[] {
  const constraints: unknown[] = [];
  for (const c of study.constraints) {
    const groups = matchGroups(c.targets, mesh.physicalGroups);
    if (groups.length === 0) continue;
    const nodeIndices = Array.from(new Set(groups.flatMap((g) => Array.from(g.nodeIndices))));
    if (c.kind === "fixed") {
      constraints.push({ kind: "fixed", node_indices: nodeIndices });
    } else if (c.kind === "sliding") {
      constraints.push({ kind: "sliding_plane", node_indices: nodeIndices, normal: c.normalOverride ?? estimateGroupNormal(groups, mesh) });
    } else if (c.kind === "cylindrical") {
      constraints.push({
        kind: "cylindrical_support", node_indices: nodeIndices,
        axis_origin: c.axisOrigin, axis_dir: c.axisDir, fix_axial: c.fixAxial, fix_tangential: c.fixTangential,
      });
    } else if (c.kind === "prescribed") {
      constraints.push({ kind: "prescribed_displacement", node_indices: nodeIndices, direction: c.direction, value_m: c.valueM });
    } else if (c.kind === "elastic") {
      const { surface_tris, nodes_per_tri } = collectSurfaceTris(groups, mesh);
      constraints.push({ kind: "elastic_foundation", surface_tris, nodes_per_tri, stiffness_n_m3: c.stiffnessNm3 });
    }
  }
  return constraints;
}

export function buildRustSolveConfig(
  doc: Generic3dDocument,
  study: FeaStudySpec,
  mesh: VolumeMeshPayload,
  thermalFieldF64?: Float64Array
) {
  const { props } = resolveStudyMaterial(doc, study);
  const loads: unknown[] = [];
  for (const l of study.loads) {
    if (l.kind === "gravity") { loads.push({ kind: "gravity", acceleration_m_s2: l.accelerationMs2 }); continue; }
    const groups = matchGroups(l.targets, mesh.physicalGroups);
    if (groups.length === 0) continue;
    const { surface_tris, nodes_per_tri } = collectSurfaceTris(groups, mesh);
    if (l.kind === "pressure") loads.push({ kind: "pressure", surface_tris, nodes_per_tri, pressure_pa: l.pressurePa });
    else if (l.kind === "force") loads.push({ kind: "total_face_force", surface_tris, nodes_per_tri, force_n: l.vectorN });
  }

  return {
    element_type: mesh.elementType,
    material: {
      youngs_modulus_pa: props.youngsModulusPa,
      poissons_ratio: props.poissonsRatio,
      density_kg_m3: props.densityKgM3,
      yield_strength_pa: props.yieldStrengthPa,
      strength_knockdown: props.isAnisotropicFdm ? (props.zAxisStrengthFactor ?? 0.65) : null,
    },
    constraints: buildConstraintsList(study, mesh),
    loads,
    thermal_field: thermalFieldF64
      ? {
          thermal_expansion_coeff: props.thermalExpansionCoeff ?? 23.1e-6,
          reference_temp: study.thermalSettings?.referenceTempC ?? 20.0,
          nodal_temperatures: Array.from(thermalFieldF64),
        }
      : null,
    num_threads: null,
  };
}

export function buildRustModalConfig(doc: Generic3dDocument, study: FeaStudySpec, mesh: VolumeMeshPayload) {
  const { props } = resolveStudyMaterial(doc, study);
  return {
    element_type: mesh.elementType,
    material: {
      youngs_modulus_pa: props.youngsModulusPa,
      poissons_ratio: props.poissonsRatio,
      density_kg_m3: props.densityKgM3,
      yield_strength_pa: props.yieldStrengthPa,
      strength_knockdown: null,
    },
    constraints: buildConstraintsList(study, mesh),
    num_modes: study.modalSettings?.numModes ?? 6,
    shift_omega_sq: study.modalSettings?.shiftOmegaSq ?? 0.0,
    max_iterations: 40,
    rel_tol: 1e-7,
    num_threads: null,
  };
}

export function buildRustThermalConfig(doc: Generic3dDocument, study: FeaStudySpec, mesh: VolumeMeshPayload) {
  const { props } = resolveStudyMaterial(doc, study);
  const boundaries: unknown[] = [];
  for (const bc of study.thermalSettings?.boundaries ?? []) {
    const groups = matchGroups(bc.targets, mesh.physicalGroups);
    if (groups.length === 0) continue;
    if (bc.kind === "fixed_temp") {
      const nodeIndices = Array.from(new Set(groups.flatMap((g) => Array.from(g.nodeIndices))));
      boundaries.push({ kind: "fixed_temperature", node_indices: nodeIndices, temperature: bc.temperatureC });
    } else if (bc.kind === "convection") {
      const { surface_tris, nodes_per_tri } = collectSurfaceTris(groups, mesh);
      boundaries.push({ kind: "convection", surface_tris, nodes_per_tri, h_w_m2k: bc.hWm2K, ambient_temp: bc.ambientTempC });
    } else if (bc.kind === "heat_flux") {
      const { surface_tris, nodes_per_tri } = collectSurfaceTris(groups, mesh);
      boundaries.push({ kind: "heat_flux", surface_tris, nodes_per_tri, flux_w_m2: bc.fluxWm2 });
    }
  }
  return {
    element_type: mesh.elementType,
    conductivity_w_mk: props.thermalConductivityWmK ?? 50.0,
    volumetric_heat_w_m3: study.thermalSettings?.volumetricHeatWm3 ?? null,
    boundaries,
    num_threads: null,
  };
}

function buildRustShellSupports(study: FeaStudySpec, mesh: VolumeMeshPayload) {
  const supports: Array<{ node_index: number; fixed_dofs: [boolean, boolean, boolean, boolean, boolean, boolean] }> = [];
  for (const c of study.constraints) {
    const groups = matchGroups(c.targets, mesh.physicalGroups);
    if (groups.length === 0) continue;
    const nodeIndices = Array.from(new Set(groups.flatMap((g) => Array.from(g.nodeIndices))));
    let dofs: [boolean, boolean, boolean, boolean, boolean, boolean] = [true, true, true, true, true, true];
    if (c.kind === "sliding") {
      const n = c.normalOverride ?? estimateGroupNormal(groups, mesh);
      const ax = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
      const len=Math.hypot(...n);
      if(!Number.isFinite(len)||len<=0||n.some((v,i)=>i!==ax&&Math.abs(v/len)>1e-8))throw new Error("MITC4 shell: oblique sliding support not implemented; use fixed or axis-aligned sliding.");
      dofs = [ax === 0, ax === 1, ax === 2, false, false, false];
    } else if (c.kind !== "fixed") {
      throw new Error(`MITC4 shell: ${c.kind} support not implemented; no substitution with fixed support.`);
    }
    for (const node_index of nodeIndices) supports.push({ node_index, fixed_dofs: dofs });
  }
  return supports;
}

export function buildRustShellStaticConfig(doc: Generic3dDocument, study: FeaStudySpec, mesh: VolumeMeshPayload) {
  const { props } = resolveStudyMaterial(doc, study);
  const loadMap = new Map<number, [number, number, number, number, number, number]>();
  const addLoad = (idx: number, fx: number, fy: number, fz: number) => {
    const cur = loadMap.get(idx) ?? [0, 0, 0, 0, 0, 0];
    cur[0] += fx; cur[1] += fy; cur[2] += fz;
    loadMap.set(idx, cur);
  };
  let gravityVec: Vec3 | null = null;
  const coords = mesh.nodeCoordsF64;

  for (const l of study.loads) {
    if (l.kind === "gravity") { gravityVec = l.accelerationMs2; continue; }
    const groups = matchGroups(l.targets, mesh.physicalGroups);
    if (groups.length === 0) continue;
    if (l.kind === "force") {
      const {surface_tris,nodes_per_tri}=collectSurfaceTris(groups,mesh);
      if(nodes_per_tri!==3||surface_tris.length===0)throw new Error("MITC4 shell face force requires valid Tri3 surface integration groups.");
      const weights=new Map<number,number>();let total=0;
      for(let i=0;i+2<surface_tris.length;i+=3){const ids=surface_tris.slice(i,i+3),a=ids[0]*3,b=ids[1]*3,c=ids[2]*3;const u=[coords[b]-coords[a],coords[b+1]-coords[a+1],coords[b+2]-coords[a+2]],v=[coords[c]-coords[a],coords[c+1]-coords[a+1],coords[c+2]-coords[a+2]];const area=.5*Math.hypot(u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]);if(!Number.isFinite(area)||area<=0)throw new Error("Degenerate shell load face.");total+=area;for(const n of ids)weights.set(n,(weights.get(n)??0)+area/3);}
      for(const [n,w] of weights)addLoad(n,l.vectorN[0]*w/total,l.vectorN[1]*w/total,l.vectorN[2]*w/total);
    } else if (l.kind === "pressure") {
      const { surface_tris,nodes_per_tri } = collectSurfaceTris(groups, mesh);
      if(nodes_per_tri!==3||!surface_tris.length)throw new Error("MITC4 shell pressure requires valid selected Tri3 surface groups.");
      for (let i = 0; i + 2 < surface_tris.length; i += 3) {
        const i0 = surface_tris[i], i1 = surface_tris[i + 1], i2 = surface_tris[i + 2];
        const p0 = i0 * 3, p1 = i1 * 3, p2 = i2 * 3;
        const ux = coords[p1] - coords[p0], uy = coords[p1 + 1] - coords[p0 + 1], uz = coords[p1 + 2] - coords[p0 + 2];
        const vx = coords[p2] - coords[p0], vy = coords[p2 + 1] - coords[p0 + 1], vz = coords[p2 + 2] - coords[p0 + 2];
        const w = -l.pressurePa / 6; // Positive pressure acts inward, consistent with solids.
        const fx = (uy * vz - uz * vy) * w, fy = (uz * vx - ux * vz) * w, fz = (ux * vy - uy * vx) * w;
        addLoad(i0, fx, fy, fz); addLoad(i1, fx, fy, fz); addLoad(i2, fx, fy, fz);
      }
    }
  }

  return {
    node_coords: Array.from(coords),
    quad_conn: Array.from(mesh.elementConn),
    thickness_m: mesh.shellThicknessM ?? study.meshSettings.shellThicknessM ?? 0.006,
    elem_thickness_m: null,
    youngs_modulus_pa: props.youngsModulusPa,
    poissons_ratio: props.poissonsRatio,
    density_kg_m3: props.densityKgM3,
    supports: buildRustShellSupports(study, mesh),
    uniform_pressure_pa: 0,
    gravity_m_s2: gravityVec,
    nodal_loads: Array.from(loadMap.entries()).map(([node_index, load_6dof]) => ({ node_index, load_6dof })),
  };
}

export function buildRustShellModalConfig(doc: Generic3dDocument, study: FeaStudySpec, mesh: VolumeMeshPayload) {
  const { props } = resolveStudyMaterial(doc, study);
  return {
    node_coords: Array.from(mesh.nodeCoordsF64),
    quad_conn: Array.from(mesh.elementConn),
    thickness_m: mesh.shellThicknessM ?? study.meshSettings.shellThicknessM ?? 0.006,
    elem_thickness_m: null,
    youngs_modulus_pa: props.youngsModulusPa,
    poissons_ratio: props.poissonsRatio,
    density_kg_m3: props.densityKgM3,
    supports: buildRustShellSupports(study, mesh),
    num_modes: study.modalSettings?.numModes ?? 6,
    shift_freq_hz: null,
    max_iterations: 40,
    rel_tol: 1e-6,
  };
}
