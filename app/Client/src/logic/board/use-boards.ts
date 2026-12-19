import {
  archiveBoardCommand,
  createBoardCommand,
  moveBoardCommand,
  moveCardToBoardCommand,
  updateBoardCommand,
  type CommandSuccess,
} from '@lpm/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';

import { useApiClient } from '../../components/ApiClientProvider.js';

export type CreateBoardInput = z.input<typeof createBoardCommand.inputSchema>;
export type UpdateBoardInput = z.input<typeof updateBoardCommand.inputSchema>;
export type MoveBoardInput = z.input<typeof moveBoardCommand.inputSchema>;
export type ArchiveBoardInput = z.input<typeof archiveBoardCommand.inputSchema>;

type BoardMutation<Input> = ReturnType<typeof useMutation<CommandSuccess, Error, Input>>;

/**
 * Making, naming, ordering and removing a project's boards.
 *
 * Every one refreshes all of the project's boards rather than the one on
 * screen: each board's view carries the picker, so a board made or renamed here
 * is news to every other board's copy as well.
 */
export function useCreateBoard(projectSlug: string): BoardMutation<CreateBoardInput> {
  const { client } = useApiClient();
  const refresh = useProjectBoardsRefresh(projectSlug);

  return useMutation({
    mutationFn: (input: CreateBoardInput) => client.command(createBoardCommand, input),
    onSuccess: refresh,
  });
}

export function useUpdateBoard(projectSlug: string): BoardMutation<UpdateBoardInput> {
  const { client } = useApiClient();
  const refresh = useProjectBoardsRefresh(projectSlug);

  return useMutation({
    mutationFn: (input: UpdateBoardInput) => client.command(updateBoardCommand, input),
    onSuccess: refresh,
  });
}

export function useMoveBoard(projectSlug: string): BoardMutation<MoveBoardInput> {
  const { client } = useApiClient();
  const refresh = useProjectBoardsRefresh(projectSlug);

  return useMutation({
    mutationFn: (input: MoveBoardInput) => client.command(moveBoardCommand, input),
    onSuccess: refresh,
  });
}

export function useArchiveBoard(projectSlug: string): BoardMutation<ArchiveBoardInput> {
  const { client } = useApiClient();
  const refresh = useProjectBoardsRefresh(projectSlug);

  return useMutation({
    mutationFn: (input: ArchiveBoardInput) => client.command(archiveBoardCommand, input),
    onSuccess: refresh,
  });
}

/**
 * Sends a card to another of the project's boards, from the card's own panel.
 *
 * The card's own copy is refreshed as well as the boards: the panel names the
 * board the card is on and offers that board's lists, and both just changed.
 */
export function useMoveCardToBoard(
  projectSlug: string,
  cardId: string,
): BoardMutation<{ toBoardId: string }> {
  const { client, baseUrl } = useApiClient();
  const queryClient = useQueryClient();
  const refresh = useProjectBoardsRefresh(projectSlug);

  return useMutation({
    mutationFn: ({ toBoardId }: { toBoardId: string }) =>
      client.command(moveCardToBoardCommand, { cardId, toBoardId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['card', baseUrl, cardId] });
      await refresh();
    },
  });
}

/** Every board of one project and its task lists, which share the `board` key. */
function useProjectBoardsRefresh(projectSlug: string): () => Promise<void> {
  const { baseUrl } = useApiClient();
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['board', baseUrl, projectSlug] }),
      queryClient.invalidateQueries({ queryKey: ['board', baseUrl, 'tasks', projectSlug] }),
    ]);
  };
}
