import {
  AgentWorkflowRunner, OmegaRuntime, ProviderRegistry, ToolRegistry,
  defineWorkflow, inputStep, outputStep, tool, toolStep,
} from "@future-agi/omega-core";
import { scriptedModel } from "@future-agi/omega-core/testing";
import { writeJsonAtomic } from "./ledger.mjs";
import { checkpointPath } from "./plan.mjs";

export { checkpointPath, loadCheckpoint, loadPlan, planPath } from "./plan.mjs";

/** One tool step per mutant. Step ids come from mutant keys, so a resumed run rebuilds the identical graph. */
export function nightWorkflow(keys) {
  const steps = keys.map((key) => toolStep(`m_${key}`, "handle_mutant", { arguments: { key } }));
  const last = steps.length ? `nodes.m_${keys.at(-1)}.content` : "input";
  return defineWorkflow({
    id: "mutant-night",
    name: "Mutant Night",
    steps: [inputStep(), ...steps, outputStep("final", { inputFrom: last })],
  }).workflow;
}

/**
 * Omega runs the night: it calls handle_mutant once per step and checkpoints after each,
 * so a killed process resumes at the first unfinished mutant.
 * The steps are deterministic tool calls (the AI work happens inside Tirion), so the
 * runtime's model slot holds an inert scripted model that is never asked anything.
 */
export function nightRunner(handle, mutantCount) {
  const tools = new ToolRegistry();
  tools.register(tool({
    name: "handle_mutant",
    description: "Take one surviving mutant through Smith (Tirion writes a test) and Warden (prove, publish, SonarQube gate).",
    inputSchema: { key: "string" },
    execute: async ({ key }) => {
      const rec = await handle(key);
      return { key, status: rec.status, pr: rec.pr?.url ?? null, costUsd: rec.costUsd };
    },
  }));
  const inert = scriptedModel({ id: "inert", turns: [{ content: "unused" }] });
  const runtime = new OmegaRuntime({ tools, providers: new ProviderRegistry().register(inert) });
  return new AgentWorkflowRunner({
    runtime,
    agents: [],
    // Omega stops a run after 64 steps by default. A night needs one per mutant, plus input and output.
    // Counted per run: a resume uses an extra step, so a shared budget would end a crashed night early.
    maxSupersteps: mutantCount + 2,
    superstepBudget: "per-invocation",
    onEvent: (e) => {
      if (e.kind === "workflow.checkpointed") writeJsonAtomic(checkpointPath(), e.checkpoint);
    },
  });
}

