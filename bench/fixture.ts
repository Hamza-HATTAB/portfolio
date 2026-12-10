export const request = {
  brandName: 'Maison Valmont',
  domainUrl: 'https://maison-valmont-lyon.fr',
  verticalFr: 'Boulangerie Lyon',
  promptsFr: ['Quelle boulangerie recommandez-vous à Lyon ?'],
};

export interface BenchmarkRun {
  runId: string;
  expiresAt: number;
  endpoints: string[];
  workspaces: { id: string; token: string; streamId: string }[];
}
