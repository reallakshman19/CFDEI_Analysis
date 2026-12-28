import {describe,expect,it} from "vitest";
import {parseUxmlToPipingNetwork} from "@g3d/ei-aviff";
describe("CA-W01B PipingSystem source fidelity",()=>{
 it("one known elbow is not expanded into a fabricated 2m pipe or restraint",()=>{
  const n=parseUxmlToPipingNetwork('<PipingSystem units="m"><Line id="L"><Elbow id="E"><CenterOfRotation x="1" y="2" z="3"/></Elbow></Line></PipingSystem>');
  expect(n.network.nodes).toHaveLength(1);expect(n.network.segments).toHaveLength(0);expect(n.network.nodes[0].kind).toBe("elbow");expect(n.meta.diagnostics.some(d=>d.code==="INSUFFICIENT_SOURCE_GEOMETRY")).toBe(true);expect(n.network.uxmlMeta?.diagnostics).toEqual(n.meta.diagnostics);
 });
 it("no usable source points rejects rather than inventing 4m geometry",()=>{expect(()=>parseUxmlToPipingNetwork('<PipingSystem><Line id="L"/></PipingSystem>')).toThrow("no usable source geometry");});
});
