import {expect,it} from "vitest";
import {refineMappedShell} from "../../../packages/solver-fea/src/surfaceTractionShellRefinement";
it("preserves original nodes, exact nodal loads, and reviewed clamped edge",()=>{
 const p=[0,0,0,1,0,0,1,1,0,0,1,0],loads=[{node_index:2,load_6dof:[1,2,3,4,5,6]}],c={node_coords:p,quad_conn:[0,1,2,3],supports:[0,1].map(node_index=>({node_index,fixed_dofs:[true,true,true,true,true,true]})),nodal_loads:loads};
 const {cfg,nodeIds}=refineMappedShell(c,["a","b","c","d"],2);
 expect(cfg.node_coords.slice(0,12)).toEqual(p);expect(nodeIds.slice(0,4)).toEqual(["a","b","c","d"]);expect(cfg.quad_conn.length/4).toBe(16);expect(cfg.node_coords.length/3).toBe(25);expect(cfg.nodal_loads).toEqual(loads);expect(cfg.supports.length).toBe(5);
 for(const f of cfg.supports)expect(cfg.node_coords[f.node_index*3+1]).toBe(0);
 expect(c.node_coords.length).toBe(12);expect(new Set(nodeIds).size).toBe(25);
});
it("rejects unsupported levels and generated id collisions",()=>{const c={node_coords:[0,0,0,1,0,0,1,1,0,0,1,0],quad_conn:[0,1,2,3],supports:[]};expect(()=>refineMappedShell(c,["a","b","c","d"],3)).toThrow();expect(()=>refineMappedShell(c,["refinement:1:edge:0:1","b","c","d"],1)).toThrow();});
