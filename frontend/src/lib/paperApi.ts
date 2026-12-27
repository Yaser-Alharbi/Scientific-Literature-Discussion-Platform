import type { createApiClient } from './apiClient';
import type { Extract, ExtractFormData, PaperResult } from '@/types/paper';

const PAPERS = '/api/papers';

export const createPaperApi = (client: ReturnType<typeof createApiClient>) => ({
  search: async (query: string) => {
    const { results } = await client.request<{ results: PaperResult[] }>(
      `${PAPERS}/search/?${new URLSearchParams({ query })}`,
    );
    return results;
  },

  getExtracts: () => client.request<Extract[]>(`${PAPERS}/extracts/`),

  saveExtract: (extract: ExtractFormData) =>
    client.request<{ id: number; message: string }>(`${PAPERS}/extracts/save/`, { method: 'POST', body: extract }),

  deleteExtract: (id: number) =>
    client.request<{ message: string }>(`${PAPERS}/extracts/${id}/`, { method: 'DELETE' }),
});
