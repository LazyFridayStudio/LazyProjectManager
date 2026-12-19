import {
  connectDiscordCommand,
  disconnectDiscordCommand,
  discordConnectionQuery,
  type DiscordConnection,
} from '@lpm/shared';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import { useApiClient } from '../../components/ApiClientProvider.js';

/** Namespaced by base URL, as everywhere: switching servers must not show the last one's channel. */
const queryKey = (baseUrl: string, projectId: string) => ['discord', baseUrl, projectId] as const;

/**
 * Where the project says a card is finished, if anywhere.
 *
 * Never the webhook's address. The server does not send it back to anybody, so
 * there is nothing here that could show it.
 */
export function useDiscordConnection(
  projectId: string,
): UseQueryResult<{ connection: DiscordConnection | null }> {
  const { client, baseUrl } = useApiClient();

  return useQuery({
    queryKey: queryKey(baseUrl, projectId),
    queryFn: () => client.query(discordConnectionQuery, { projectId }),
  });
}

export function useConnectDiscord(
  projectId: string,
): ReturnType<typeof useMutation<unknown, Error, { webhookUrl: string }>> {
  const { client, baseUrl } = useApiClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ webhookUrl }: { webhookUrl: string }) =>
      client.command(connectDiscordCommand, { projectId, webhookUrl }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKey(baseUrl, projectId) });
      // An open card says whether its posts will hear about it, which this
      // just changed.
      await queryClient.invalidateQueries({ queryKey: ['card', baseUrl] });
    },
  });
}

export function useDisconnectDiscord(
  projectId: string,
): ReturnType<typeof useMutation<unknown, Error, void>> {
  const { client, baseUrl } = useApiClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => client.command(disconnectDiscordCommand, { projectId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKey(baseUrl, projectId) });
      await queryClient.invalidateQueries({ queryKey: ['card', baseUrl] });
    },
  });
}
