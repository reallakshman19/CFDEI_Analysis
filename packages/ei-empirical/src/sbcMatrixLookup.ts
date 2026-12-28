import {
  classifySbcActionTier,
  evaluateType1SbcMatrixKernel,
  SBC_BRANCH_LENGTH_SCORES,
  SBC_FITTING_SCORES,
  SBC_LOCATION_SCORES,
  SBC_MIN_DIA_SCORES,
  SBC_PARENT_SCHEDULE_SCORES,
  SBC_VALVE_COUNT_SCORES,
  type EmpiricalFieldMap,
} from "@g3d/core-contracts";
import { boolField, optField, selectField } from "./numericHelpers";

export {
  classifySbcActionTier,
  SBC_BRANCH_LENGTH_SCORES,
  SBC_FITTING_SCORES,
  SBC_LOCATION_SCORES,
  SBC_MIN_DIA_SCORES,
  SBC_PARENT_SCHEDULE_SCORES,
  SBC_VALVE_COUNT_SCORES,
};

export interface Type1SbcMatrixResult {
  fittingScore: number;
  branchLengthScore: number;
  valveCountScore: number;
  parentScheduleScore: number;
  minDiaScore: number;
  locationScoreA: number;
  lofGeom: number;
  lofLoc: number;
  modifier: number;
  lofCap: number;
  lof: number;
  actionTier: string;
}

export function evaluateType1SbcMatrix(v: EmpiricalFieldMap): Type1SbcMatrixResult {
  return evaluateType1SbcMatrixKernel({
    fittingType: selectField(v, "fitting_type", Object.keys(SBC_FITTING_SCORES) as [string, ...string[]]),
    branchLengthBand: selectField(v, "branch_length_band", Object.keys(SBC_BRANCH_LENGTH_SCORES) as [string, ...string[]]),
    valveCount: selectField(v, "valve_count", Object.keys(SBC_VALVE_COUNT_SCORES) as [string, ...string[]]),
    parentScheduleSbc: selectField(v, "parent_schedule_sbc", Object.keys(SBC_PARENT_SCHEDULE_SCORES) as [string, ...string[]]),
    sbcNominalDia: selectField(v, "sbc_nominal_dia", Object.keys(SBC_MIN_DIA_SCORES) as [string, ...string[]]),
    locationOnParent: selectField(v, "location_on_parent", Object.keys(SBC_LOCATION_SCORES) as [string, ...string[]]),
    gs09PartialSupport: boolField(v, "gs09_partial_support", false),
    mainLof: optField(v, "main_lof", 0) ?? 1.0,
  });
}
