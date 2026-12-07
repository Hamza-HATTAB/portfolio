import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { ChatGoogleGenerativeAI } from '@langchain/google-genai';
import {
  JsonLdValidationResult,
  VisiblePageFacts,
  validateJsonLdProposal,
} from '@portfolio/contracts';

const GeoJsonLdState = Annotation.Root({
  facts: Annotation<VisiblePageFacts>(),
  brandName: Annotation<string>(),
  verticalFr: Annotation<string>(),
  fixtureOnly: Annotation<boolean>(),
  proposedJsonLd: Annotation<string>({
    reducer: (_curr, upd) => upd,
    default: () => '',
  }),
  validation: Annotation<JsonLdValidationResult>({
    reducer: (_curr, upd) => upd,
    default: () => ({ valid: false, errors: [], evidenceMatched: [] }),
  }),
  attempts: Annotation<number>({
    reducer: (curr, upd) => curr + upd,
    default: () => 0,
  }),
});

function buildDeterministicJsonLd(
  facts: VisiblePageFacts,
  brandName: string,
  verticalFr: string,
): string {
  const payload = {
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: facts.h1 || brandName,
    url: facts.url,
    description: facts.metaDescription || facts.title,
    additionalType: verticalFr,
    areaServed: 'Lyon, France',
  };
  return JSON.stringify(payload, null, 2);
}

async function proposeJsonLdNode(state: typeof GeoJsonLdState.State) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (state.fixtureOnly || !apiKey || process.env.DEMO_MODE === 'fixture') {
    return {
      proposedJsonLd: buildDeterministicJsonLd(
        state.facts,
        state.brandName,
        state.verticalFr,
      ),
      attempts: 1,
    };
  }

  try {
    const model = new ChatGoogleGenerativeAI({
      apiKey,
      model: 'gemini-3.5-flash-lite',
      temperature: 0,
    });
    const priorErrors = state.validation.errors.join('; ');
    const prompt = [
      'Return ONLY valid JSON (no markdown fences) for a Schema.org LocalBusiness JSON-LD.',
      'Use ONLY facts explicitly present below:',
      `url: ${state.facts.url}`,
      `title: ${state.facts.title}`,
      `h1: ${state.facts.h1}`,
      `metaDescription: ${state.facts.metaDescription}`,
      priorErrors ? `Fix these validation errors: ${priorErrors}` : '',
    ].join('\n');

    const res = await model.invoke(prompt);
    const text = typeof res.content === 'string' ? res.content : JSON.stringify(res.content);
    const cleaned = text.replace(/^```json\s*|\s*```$/g, '').trim();
    return { proposedJsonLd: cleaned, attempts: 1 };
  } catch {
    // Fail-safe fallback to deterministic proposal from visible facts
    return {
      proposedJsonLd: buildDeterministicJsonLd(
        state.facts,
        state.brandName,
        state.verticalFr,
      ),
      attempts: 1,
    };
  }
}

async function validateJsonLdNode(state: typeof GeoJsonLdState.State) {
  const validation = validateJsonLdProposal(state.proposedJsonLd, state.facts);
  return { validation };
}

function routeAfterValidation(state: typeof GeoJsonLdState.State) {
  if (state.validation.valid || state.attempts >= 2) {
    return END;
  }
  return 'proposeJsonLd';
}

const workflow = new StateGraph(GeoJsonLdState)
  .addNode('proposeJsonLd', proposeJsonLdNode)
  .addNode('validateJsonLd', validateJsonLdNode)
  .addEdge(START, 'proposeJsonLd')
  .addEdge('proposeJsonLd', 'validateJsonLd')
  .addConditionalEdges('validateJsonLd', routeAfterValidation, {
    [END]: END,
    proposeJsonLd: 'proposeJsonLd',
  });

const jsonLdGraph = workflow.compile();

export async function runJsonLdSuggestionGraph(input: {
  facts: VisiblePageFacts;
  brandName: string;
  verticalFr: string;
  fixtureOnly?: boolean;
}) {
  return jsonLdGraph.invoke(
    {
      facts: input.facts,
      brandName: input.brandName,
      verticalFr: input.verticalFr,
      fixtureOnly: input.fixtureOnly ?? false,
    },
    { recursionLimit: 10 },
  );
}
