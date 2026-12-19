import {
  boardViewQuery,
  syncIssuesCommand,
  type BoardView,
  type CommandSuccess,
} from '@lpm/shared';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { z } from 'zod';

import { useApiClient } from '../../components/ApiClientProvider.js';
import { boardViewKey, type BoardAddress } from './board-address.js';

/**
 * One of a project's boards: the one asked for, or the main one.
 *
 * Namespaced by base URL like every other query: switching servers must not show
 * the previous server's board for even one frame.
 *
 * Switching to another board of the same project keeps the one on screen until
 * the next arrives, rather than blanking the screen to say it is loading. Never
 * across projects: another project's board standing in, even briefly, is a
 * wrong answer rather than a slow one.
 */
export function useBoard(address: BoardAddress): UseQueryResult<BoardView> {
  const { client, baseUrl } = useApiClient();

  return useQuery({
    queryKey: boardViewKey(baseUrl, address),
    queryFn: () => client.query(boardViewQuery, { slug: address.slug, boardId: address.boardId }),
    placeholderData: (previous) => sameProject(previous, address.slug),
  });
}

/** The previous view, if it was of the same project; otherwise nothing. */
export function sameProject<View extends { readonly project: { readonly slug: string } }>(
  previous: View | undefined,
  slug: string,
): View | undefined {
  return previous?.project.slug === slug ? previous : undefined;
}

export type SyncIssuesInput = z.input<typeof syncIssuesCommand.inputSchema>;

/**
 * Reads the repository's issues onto this board.
 *
 * Both caches, because a sync can change both: the board draws the cards, and
 * the sidebar counts them.
 */
export function useSyncIssues(): ReturnType<
  typeof useMutation<CommandSuccess, Error, SyncIssuesInput>
> {
  const { client, baseUrl } = useApiClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: SyncIssuesInput) => client.command(syncIssuesCommand, input),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['board', baseUrl] }),
        queryClient.invalidateQueries({ queryKey: ['projects', baseUrl] }),
      ]);
    },
  });
}
