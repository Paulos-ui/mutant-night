import { join } from "node:path";
import { config } from "./config.mjs";
import { readJson } from "./ledger.mjs";

// Kept apart from workflow.mjs so `status` and `report` never load Omega.
export const planPath = () => join(config.stateDir, "run.json");
export const checkpointPath = () => join(config.stateDir, "checkpoint.json");
export const loadPlan = () => readJson(planPath(), null);
export const loadCheckpoint = () => readJson(checkpointPath(), null);
