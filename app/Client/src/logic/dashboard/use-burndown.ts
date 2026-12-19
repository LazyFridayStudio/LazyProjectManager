import { projectBurndownQuery, type ProjectBurndownView } from '@lpm/shared';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { useApiClient } from '../../components/ApiClientProvider.js';

/**
 * Points left, day by day, for the milestone that is running.
 *
 * Under the `projects` key for the same reason as the dashboard beside it:
 * closing a card on the board has to move today's end of the line.
 */
export function useBurndown(slug: string): UseQueryResult<ProjectBurndownView> {
  const { client, baseUrl } = useApiClient();

  return useQuery({
    queryKey: ['projects', baseUrl, 'burndown', slug],
    queryFn: () => client.query(projectBurndownQuery, { slug }),
  });
}
