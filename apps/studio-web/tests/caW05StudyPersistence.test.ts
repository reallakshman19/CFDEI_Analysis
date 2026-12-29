import {describe,it,expect} from "vitest";
import {createDefaultDocument} from "@g3d/core-contracts";
import {useSceneStore,historyManager,serializeProjectJson} from "../src/state";
import {commitStudy,currentStudy,DEFAULT_STATIC_STUDY,importNativeStudyProject} from "../src/ui/nativeStudyProject";
describe("W05 native study persistence",()=>{
 it("persists actual study input, dirty state, undo and reload without results",async()=>{const doc=createDefaultDocument();historyManager.clear();useSceneStore.getState().loadDocument(doc);const changed={...DEFAULT_STATIC_STUDY,meshSettings:{...DEFAULT_STATIC_STUDY.meshSettings,elementOrder:1 as const},loads:[{id:"g",kind:"gravity" as const,accelerationMs2:[0,-9.81,0] as [number,number,number]}]};commitStudy(changed);const stored=useSceneStore.getState().document;expect(currentStudy(stored)).toEqual(changed);expect(useSceneStore.getState().dirty).toBe(true);const loaded=await importNativeStudyProject(new File([serializeProjectJson(stored)],"study.g3d.json"));expect(loaded?.studies).toEqual(stored.studies);historyManager.undo();expect(currentStudy(useSceneStore.getState().document)).toEqual(DEFAULT_STATIC_STUDY);historyManager.redo();expect(currentStudy(useSceneStore.getState().document)).toEqual(changed);historyManager.clear();});
 it("refuses invalid saved studies before replacing current project",async()=>{const doc=createDefaultDocument();const file=new File([JSON.stringify({...doc,studies:{study_default:{...DEFAULT_STATIC_STUDY,targetNodeIds:["missing"]}}})],"invalid.g3d.json");await expect(importNativeStudyProject(file)).rejects.toThrow(/missing CAD/);});
});

