import type { createApiClient } from './apiClient';
import type { PaperResult } from '@/types/paper';

const PAPERS = '/api/papers';

export const createPaperApi = (client: ReturnType<typeof createApiClient>) => ({
  search: async (query: string) => {
    const { results } = await client.request<{ results: PaperResult[] }>(
      `${PAPERS}/search/?${new URLSearchParams({ query })}`,
    );
    return results;
  },
});
