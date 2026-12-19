import {
  addWebhookRuleCommand,
  createWebhookCommand,
  removeWebhookCommand,
  removeWebhookRuleCommand,
  rotateWebhookSecretCommand,
  testWebhookCommand,
  updateWebhookCommand,
  updateWebhookRuleCommand,
  webhooksQuery,
  type CommandDefinition,
  type CommandSuccess,
  type WebhookView,
} from '@lpm/shared';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type UseMutationResult,
  type UseQueryResult,
} from '@tanstack/react-query';
import type { z } from 'zod';

import { useApiClient } from '../../components/ApiClientProvider.js';

/** Namespaced by base URL, as everywhere: switching servers must not show the last one's webhooks. */
const queryKey = (baseUrl: string, projectId: string) => ['webhooks', baseUrl, projectId] as const;

/**
 * Where the project tells the world about its cards, and what it tells.
 *
 * Never a webhook's address, nor a JSON webhook's secret. The server does not
 * send either back to anybody, so there is nothing here that could show them.
 */
export function useWebhooks(projectId: string): UseQueryResult<{ webhooks: WebhookView[] }> {
  const { client, baseUrl } = useApiClient();

  return useQuery({
    queryKey: queryKey(baseUrl, projectId),
    queryFn: () => client.query(webhooksQuery, { projectId }),
  });
}

/** The input a command takes, without the project the hook already knows. */
type InputOf<TDefinition extends CommandDefinition> = z.input<TDefinition['inputSchema']>;

export type WebhookMutation<TDefinition extends CommandDefinition> = UseMutationResult<
  CommandSuccess,
  Error,
  InputOf<TDefinition>
>;

/**
 * One command about the project's webhooks, refreshing what it changes: the
 * list here, and every open card, which says whether the project has a webhook
 * to tell its posts.
 */
function useWebhookCommand<TDefinition extends CommandDefinition>(
  projectId: string,
  definition: TDefinition,
): WebhookMutation<TDefinition> {
  const { client, baseUrl } = useApiClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: InputOf<TDefinition>) => client.command(definition, input),
    // Settled rather than succeeded: a test that was refused still wrote down
    // why, on the webhook, and the list should show it.
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKey(baseUrl, projectId) });
      await queryClient.invalidateQueries({ queryKey: ['card', baseUrl] });
    },
  });
}

export function useCreateWebhook(projectId: string): WebhookMutation<typeof createWebhookCommand> {
  return useWebhookCommand(projectId, createWebhookCommand);
}

export function useUpdateWebhook(projectId: string): WebhookMutation<typeof updateWebhookCommand> {
  return useWebhookCommand(projectId, updateWebhookCommand);
}

export function useRemoveWebhook(projectId: string): WebhookMutation<typeof removeWebhookCommand> {
  return useWebhookCommand(projectId, removeWebhookCommand);
}

export function useTestWebhook(projectId: string): WebhookMutation<typeof testWebhookCommand> {
  return useWebhookCommand(projectId, testWebhookCommand);
}

export function useRotateWebhookSecret(
  projectId: string,
): WebhookMutation<typeof rotateWebhookSecretCommand> {
  return useWebhookCommand(projectId, rotateWebhookSecretCommand);
}

export function useAddWebhookRule(
  projectId: string,
): WebhookMutation<typeof addWebhookRuleCommand> {
  return useWebhookCommand(projectId, addWebhookRuleCommand);
}

export function useUpdateWebhookRule(
  projectId: string,
): WebhookMutation<typeof updateWebhookRuleCommand> {
  return useWebhookCommand(projectId, updateWebhookRuleCommand);
}

export function useRemoveWebhookRule(
  projectId: string,
): WebhookMutation<typeof removeWebhookRuleCommand> {
  return useWebhookCommand(projectId, removeWebhookRuleCommand);
}
