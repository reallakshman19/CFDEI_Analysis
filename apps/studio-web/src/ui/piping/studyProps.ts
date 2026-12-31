import type {ReactNode,MutableRefObject} from "react";
import type {Engines} from "./meshStudies";
import type {EngineeringWorkspaceState,InstalledLayout} from "@g3d/core-contracts";
import type {ViewportCanvasHandle} from "../../viewport/ViewportCanvas";
export type StudyProps={
 commit:(net:NonNullable<EngineeringWorkspaceState["pipingNetwork"]>,label:string)=>void;
 state:EngineeringWorkspaceState;layout:InstalledLayout;engines:Engines;results:boolean;
 viewport:MutableRefObject<ViewportCanvasHandle|null>;selected?:string;pick:(id:string)=>void;
 show:(tab:"Analysis"|"Results")=>void;children:ReactNode;saved:ReactNode;
};
