import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { geoFieldEvidence, type GeoFieldEvidence, type VisiblePageFacts } from '@portfolio/contracts';
import {
  applyToSnapshot, proposeOperations, selectExistingEntity, validatePatchedSnapshot,
  type EntitySelection, type JsonLdOperation,
} from './jsonld-patch';

export const GEO_PATCH_GRAPH_VERSION = 'a2-jsonld-v1';
export const GEO_PATCH_METHOD = 'deterministic';

type GraphInput = { facts: VisiblePageFacts; evidence: GeoFieldEvidence[]; parseIssues: string[] };
type Applied = ReturnType<typeof applyToSnapshot>;
type Validation = ReturnType<typeof validatePatchedSnapshot>;
type Decision = 'VALID' | 'NO_CHANGE' | 'NEEDS_REVIEW' | 'FAILED';

const GraphState = Annotation.Root({
  input: Annotation<GraphInput>(),
  evidence: Annotation<GeoFieldEvidence[]>(),
  selection: Annotation<{ existing?: EntitySelection }>(),
  operations: Annotation<JsonLdOperation[]>(),
  applied: Annotation<{ output?: Applied; error?: string }>(),
  validation: Annotation<Validation>(),
  attempts: Annotation<number>(),
  status: Annotation<Decision>(),
});

type State = typeof GraphState.State;

function apply(state: State, operations = state.operations): State['applied'] {
  try {
    return { output: applyToSnapshot(state.input.facts.existingJsonLd, state.selection.existing, operations, state.evidence) };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

function validate(state: State, applied = state.applied): Validation {
  return applied.error
    ? { valid: false, errors: [applied.error], evidenceMatched: [] }
    : validatePatchedSnapshot(applied.output, state.input.facts, state.input.parseIssues);
}

const workflow = new StateGraph(GraphState)
  .addNode('extractFacts', ({ input }) => {
    const grounded = geoFieldEvidence(input.facts);
    const evidence = input.evidence.filter((item) => grounded.some((fact) =>
      fact.id === item.id && fact.field === item.field && fact.source === item.source && fact.value === item.value,
    ));
    return { evidence };
  })
  .addNode('selectExistingEntity', (state) => ({ selection: { existing: selectExistingEntity(state.input.facts) } }))
  .addNode('proposeOperations', (state) => ({
    operations: proposeOperations(state.evidence, state.selection.existing), attempts: 1,
  }))
  .addNode('applyToSnapshot', (state) => ({ applied: apply(state) }))
  .addNode('validate', (state) => ({ validation: validate(state) }))
  .addNode('acceptOrRepairOnce', (state) => {
    if (state.validation.valid) {
      return { status: state.operations.length ? 'VALID' : 'NO_CHANGE' } as const;
    }
    const operations = proposeOperations(state.evidence, state.selection.existing, true);
    const applied = apply(state, operations);
    const validation = validate(state, applied);
    const status: Decision = validation.valid
      ? operations.length ? 'VALID' : 'NO_CHANGE'
      : applied.error ? 'FAILED' : 'NEEDS_REVIEW';
    return { status, operations, applied, validation, attempts: 2 };
  })
  .addEdge(START, 'extractFacts')
  .addEdge('extractFacts', 'selectExistingEntity')
  .addEdge('selectExistingEntity', 'proposeOperations')
  .addEdge('proposeOperations', 'applyToSnapshot')
  .addEdge('applyToSnapshot', 'validate')
  .addEdge('validate', 'acceptOrRepairOnce')
  .addEdge('acceptOrRepairOnce', END)
  .compile();

export async function runJsonLdPatchGraph(input: GraphInput) {
  const result = await workflow.invoke({ input }, { recursionLimit: 10 });
  return {
    status: result.status,
    operations: result.status === 'VALID' ? result.operations : [],
    evidenceMap: result.status === 'VALID' ? result.applied.output?.evidenceMap ?? {} : {},
    errors: result.validation.errors,
    attempts: result.attempts,
    method: GEO_PATCH_METHOD,
    graphVersion: GEO_PATCH_GRAPH_VERSION,
  };
}
