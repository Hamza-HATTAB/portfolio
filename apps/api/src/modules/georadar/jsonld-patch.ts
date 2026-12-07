import {
  validateJsonLdProposal, type GeoFieldEvidence, type JsonLdValidationResult, type VisiblePageFacts,
} from '@portfolio/contracts';

type Entity = Record<string, unknown>;
type EntityPath = [number] | [number, '@graph', number];

export interface EntitySelection {
  path: EntityPath;
  entity: Entity;
  inheritsContext: boolean;
}

export interface JsonLdOperation {
  op: 'add' | 'replace';
  path: string;
  value: string | Record<string, string>;
  evidenceIds: string[];
}

const schemaContext = 'https://schema.org';
const isEntity = (value: unknown): value is Entity =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const pointer = (path: ReadonlyArray<number | string>) =>
  '/' + path.map((part) => String(part).replace(/~/g, '~0').replace(/\//g, '~1')).join('/');

export function selectExistingEntity(facts: VisiblePageFacts): EntitySelection | undefined {
  const matches = (value: unknown, inheritedContext = false): value is Entity => {
    if (!isEntity(value) || typeof value['@type'] !== 'string' || Array.isArray(value['@graph'])) return false;
    const context = value['@context'];
    if (context !== undefined && context !== schemaContext) return false;
    if (value.url === facts.url) return true;
    return value.url === undefined && (inheritedContext || context === schemaContext) &&
      (value.name === facts.h1 || value.name === facts.title) && !!value.name;
  };

  for (let i = 0; i < facts.existingJsonLd.length; i++) {
    const entity = facts.existingJsonLd[i];
    if (matches(entity)) return { path: [i], entity, inheritsContext: false };
    if (entity['@context'] !== schemaContext || !Array.isArray(entity['@graph'])) continue;
    const graph: unknown[] = entity['@graph'];
    const index = graph.findIndex((entry) => matches(entry, true));
    if (index >= 0 && matches(graph[index], true)) {
      return { path: [i, '@graph', index], entity: graph[index], inheritsContext: true };
    }
  }
}

export function proposeOperations(
  evidence: GeoFieldEvidence[],
  selection?: EntitySelection,
  minimal = false,
): JsonLdOperation[] {
  const fields = new Map<GeoFieldEvidence['field'], GeoFieldEvidence>();
  for (const fact of evidence) {
    if (!fields.has(fact.field) && (!minimal || fact.field !== 'description')) fields.set(fact.field, fact);
  }
  if (!fields.has('name')) return [];

  if (!selection) {
    return [{
      op: 'add', path: '/-',
      value: Object.fromEntries([...fields].map(([field, fact]) => [field, fact.value])),
      evidenceIds: [...fields.values()].map(({ id }) => id),
    }];
  }

  const operations: JsonLdOperation[] = [];
  for (const [field, fact] of fields) {
    if (field === '@type' || (field === '@context' && selection.inheritsContext)) continue;
    const previous = selection.entity[field];
    if (previous !== undefined && previous !== null && previous !== '') continue;
    operations.push({
      op: Object.hasOwn(selection.entity, field) ? 'replace' : 'add',
      path: pointer([...selection.path, field]),
      value: fact.value,
      evidenceIds: [fact.id],
    });
  }
  return operations;
}

export function applyToSnapshot(
  documents: Entity[],
  selection: EntitySelection | undefined,
  operations: JsonLdOperation[],
  evidence: GeoFieldEvidence[],
) {
  const output = structuredClone(documents);
  let entity: Entity | undefined;
  if (selection) {
    const [index, graph, child] = selection.path;
    const parent = output[index];
    const candidate: unknown = graph && child !== undefined && Array.isArray(parent?.[graph]) ? parent[graph][child] : parent;
    if (!isEntity(candidate)) throw new Error('Selected JSON-LD entity is missing from the snapshot');
    entity = candidate;
  }

  const used = new Map<string, GeoFieldEvidence>();
  const prove = (field: string, value: unknown, ids: string[]) => {
    const match = evidence.find((item) => item.field === field && item.value === value && ids.includes(item.id));
    if (!match) throw new Error(`Missing evidence for ${field}`);
    used.set(match.id, match);
    return match.id;
  };

  for (const operation of operations) {
    const verified: string[] = [];
    if (!selection && operation.path === '/-' && operation.op === 'add' && !entity && isEntity(operation.value)) {
      for (const [field, value] of Object.entries(operation.value)) {
        verified.push(prove(field, value, operation.evidenceIds));
      }
      entity = structuredClone(operation.value);
      output.push(entity);
    } else {
      if (!selection || !entity || typeof operation.value !== 'string') throw new Error('Invalid patch target');
      const field = evidence.find((fact) => operation.path === pointer([...selection.path, fact.field]))?.field;
      if (!field) throw new Error('Patch target is outside the grounded fields');
      if (operation.op !== (Object.hasOwn(entity, field) ? 'replace' : 'add')) {
        throw new Error('Patch operation does not match the snapshot');
      }
      verified.push(prove(field, operation.value, operation.evidenceIds));
      entity[field] = operation.value;
    }
    if (verified.length !== operation.evidenceIds.length || verified.some((id) => !operation.evidenceIds.includes(id))) {
      throw new Error('Patch operation contains unused evidence');
    }
  }

  const context = selection?.inheritsContext ? { '@context': schemaContext } : {};
  return {
    entity: entity && { ...context, ...entity },
    existing: selection && { ...context, ...selection.entity },
    evidenceMap: Object.fromEntries(used),
  };
}

export function validatePatchedSnapshot(
  applied: ReturnType<typeof applyToSnapshot> | undefined,
  facts: VisiblePageFacts,
  parseIssues: string[],
): JsonLdValidationResult {
  if (parseIssues.length) return { valid: false, errors: parseIssues, evidenceMatched: [] };
  if (!applied?.entity) return {
    valid: false, errors: ['No page-grounded entity could be proposed'], evidenceMatched: [],
  };
  return validateJsonLdProposal(JSON.stringify(applied.entity), facts, applied.existing);
}
