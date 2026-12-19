import { taskListQuery, type TaskListView } from '@lpm/shared';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import { useApiClient } from '../../components/ApiClientProvider.js';
import { taskListKey, type BoardAddress } from './board-address.js';
import { sameProject } from './use-board.js';

/**
 * Every card on one of a project's boards, as a list.
 *
 * Under the `board` key, so the same invalidation frame that refreshes the board
 * refreshes this: a card moved in one view has moved in the other, and two views
 * of one project disagreeing is worse than either being a moment late.
 */
export function useTaskList(address: BoardAddress): UseQueryResult<TaskListView> {
  const { client, baseUrl } = useApiClient();

  return useQuery({
    queryKey: taskListKey(baseUrl, address),
    queryFn: () => client.query(taskListQuery, { slug: address.slug, boardId: address.boardId }),
    // The list on screen stays while another board's arrives, as the board does.
    placeholderData: (previous) => sameProject(previous, address.slug),
  });
}
