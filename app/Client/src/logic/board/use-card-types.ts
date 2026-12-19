import {
  cardTypesQuery,
  createCardTypeCommand,
  deleteCardTypeCommand,
  makeCardTypeDefaultCommand,
  moveCardTypeCommand,
  retireCardTypeCommand,
  updateCardTypeCommand,
  type CardTypesView,
  type CommandSuccess,
} from '@lpm/shared';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { z } from 'zod';

import { useApiClient } from '../../components/ApiClientProvider.js';

export type CreateCardTypeInput = z.input<typeof createCardTypeCommand.inputSchema>;
export type UpdateCardTypeInput = z.input<typeof updateCardTypeCommand.inputSchema>;
export type MoveCardTypeInput = z.input<typeof moveCardTypeCommand.inputSchema>;
export type RetireCardTypeInput = z.input<typeof retireCardTypeCommand.inputSchema>;
export type MakeCardTypeDefaultInput = z.input<typeof makeCardTypeDefaultCommand.inputSchema>;
export type DeleteCardTypeInput = z.input<typeof deleteCardTypeCommand.inputSchema>;

type CardTypeMutation<Input> = ReturnType<typeof useMutation<CommandSuccess, Error, Input>>;

/**
 * Every card type one project has, in its order, retired ones included.
 *
 * Under the `board` key, so the frame that refreshes the board when somebody
 * renames a type in settings refreshes the pickers and filters built from this.
 */
export function useCardTypes(slug: string): UseQueryResult<CardTypesView> {
  const { client, baseUrl } = useApiClient();

  return useQuery({
    queryKey: ['board', baseUrl, 'cardTypes', slug],
    queryFn: () => client.query(cardTypesQuery, { slug }),
  });
}

/**
 * Refreshes everything a change to a type can show up in.
 *
 * Every board and task list draws a card's type from the card, the open card
 * does, and the dashboard counts open work by type. All of them, rather than
 * the one project's: the keys for a card and the dashboard do not say which
 * project they belong to, and a type changes rarely enough for that not to
 * matter.
 */
function useCardTypesRefresh(): () => Promise<void> {
  const { baseUrl } = useApiClient();
  const queryClient = useQueryClient();

  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['board', baseUrl] }),
      queryClient.invalidateQueries({ queryKey: ['card', baseUrl] }),
      queryClient.invalidateQueries({ queryKey: ['projects', baseUrl] }),
    ]);
  };
}

export function useCreateCardType(): CardTypeMutation<CreateCardTypeInput> {
  const { client } = useApiClient();
  const refresh = useCardTypesRefresh();

  return useMutation({
    mutationFn: (input: CreateCardTypeInput) => client.command(createCardTypeCommand, input),
    onSuccess: refresh,
  });
}

export function useUpdateCardType(): CardTypeMutation<UpdateCardTypeInput> {
  const { client } = useApiClient();
  const refresh = useCardTypesRefresh();

  return useMutation({
    mutationFn: (input: UpdateCardTypeInput) => client.command(updateCardTypeCommand, input),
    onSuccess: refresh,
  });
}

export function useMoveCardType(): CardTypeMutation<MoveCardTypeInput> {
  const { client } = useApiClient();
  const refresh = useCardTypesRefresh();

  return useMutation({
    mutationFn: (input: MoveCardTypeInput) => client.command(moveCardTypeCommand, input),
    onSuccess: refresh,
  });
}

export function useRetireCardType(): CardTypeMutation<RetireCardTypeInput> {
  const { client } = useApiClient();
  const refresh = useCardTypesRefresh();

  return useMutation({
    mutationFn: (input: RetireCardTypeInput) => client.command(retireCardTypeCommand, input),
    onSuccess: refresh,
  });
}

export function useMakeCardTypeDefault(): CardTypeMutation<MakeCardTypeDefaultInput> {
  const { client } = useApiClient();
  const refresh = useCardTypesRefresh();

  return useMutation({
    mutationFn: (input: MakeCardTypeDefaultInput) =>
      client.command(makeCardTypeDefaultCommand, input),
    onSuccess: refresh,
  });
}

export function useDeleteCardType(): CardTypeMutation<DeleteCardTypeInput> {
  const { client } = useApiClient();
  const refresh = useCardTypesRefresh();

  return useMutation({
    mutationFn: (input: DeleteCardTypeInput) => client.command(deleteCardTypeCommand, input),
    onSuccess: refresh,
  });
}
