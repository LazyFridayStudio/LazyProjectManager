import {
  addBoardMeasureCommand,
  addLayoutBlockCommand,
  addWorkshopOverviewCommand,
  arrangeMetricsCommand,
  editLayoutBlockCommand,
  metricHistoryQuery,
  metricsQuery,
  readMetricNowCommand,
  removeLayoutBlockCommand,
  removeMetricCommand,
  setCardRangeCommand,
  setMetricReadIntervalCommand,
  setSteamKeyCommand,
  setTabRangeCommand,
  trackMetricsCommand,
  type CommandDefinition,
  type CommandSuccess,
  type MetricHistoryView,
  type MetricsView,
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

/**
 * How often an open Metrics tab asks again.
 *
 * The worker reads each item as often as the project chose — every half hour at
 * the most — and those readings are not events: a line in the audit trail per
 * reading per item would bury everything a person did. So the tab keeps itself
 * current on its own clock instead. Five minutes is a sixth of the shortest
 * choice: soon enough that a fresh reading shows while somebody is still
 * looking, and nothing to a server.
 */
const ASK_AGAIN_EVERY_MS = 5 * 60 * 1000;

/**
 * Under `metrics` so the realtime invalidation reaches both: an item tracked in
 * another tab appears here, and one removed there leaves.
 */
const listKey = (baseUrl: string, slug: string) => ['metrics', baseUrl, 'list', slug] as const;
const historyKey = (baseUrl: string, metricId: string) =>
  ['metrics', baseUrl, 'history', metricId] as const;

/** What a project tracks, as tiles. */
export function useMetrics(slug: string): UseQueryResult<MetricsView> {
  const { client, baseUrl } = useApiClient();

  return useQuery({
    queryKey: listKey(baseUrl, slug),
    queryFn: () => client.query(metricsQuery, { slug }),
    refetchInterval: ASK_AGAIN_EVERY_MS,
  });
}

/** Every reading one item has, asked for once it is opened. */
export function useMetricHistory(metricId: string): UseQueryResult<MetricHistoryView> {
  const { client, baseUrl } = useApiClient();

  return useQuery({
    queryKey: historyKey(baseUrl, metricId),
    queryFn: () => client.query(metricHistoryQuery, { metricId }),
    refetchInterval: ASK_AGAIN_EVERY_MS,
  });
}

type InputOf<TDefinition extends CommandDefinition> = z.input<TDefinition['inputSchema']>;

export type MetricMutation<TDefinition extends CommandDefinition> = UseMutationResult<
  CommandSuccess,
  Error,
  InputOf<TDefinition>
>;

/** One command about what a project tracks, refreshing every tile and panel on settling. */
function useMetricCommand<TDefinition extends CommandDefinition>(
  definition: TDefinition,
): MetricMutation<TDefinition> {
  const { client, baseUrl } = useApiClient();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: InputOf<TDefinition>) => client.command(definition, input),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['metrics', baseUrl] });
    },
  });
}

export function useTrackMetrics(): MetricMutation<typeof trackMetricsCommand> {
  return useMetricCommand(trackMetricsCommand);
}

export function useAddBoardMeasure(): MetricMutation<typeof addBoardMeasureCommand> {
  return useMetricCommand(addBoardMeasureCommand);
}

export function useAddWorkshopOverview(): MetricMutation<typeof addWorkshopOverviewCommand> {
  return useMetricCommand(addWorkshopOverviewCommand);
}

export function useAddLayoutBlock(): MetricMutation<typeof addLayoutBlockCommand> {
  return useMetricCommand(addLayoutBlockCommand);
}

export function useEditLayoutBlock(): MetricMutation<typeof editLayoutBlockCommand> {
  return useMetricCommand(editLayoutBlockCommand);
}

export function useRemoveLayoutBlock(): MetricMutation<typeof removeLayoutBlockCommand> {
  return useMetricCommand(removeLayoutBlockCommand);
}

export function useArrangeMetrics(): MetricMutation<typeof arrangeMetricsCommand> {
  return useMetricCommand(arrangeMetricsCommand);
}

export function useRemoveMetric(): MetricMutation<typeof removeMetricCommand> {
  return useMetricCommand(removeMetricCommand);
}

/** Reads a block again now: the refresh on an opened block. */
export function useReadMetricNow(): MetricMutation<typeof readMetricNowCommand> {
  return useMetricCommand(readMetricNowCommand);
}

export function useSetSteamKey(): MetricMutation<typeof setSteamKeyCommand> {
  return useMetricCommand(setSteamKeyCommand);
}

export function useSetMetricReadInterval(): MetricMutation<typeof setMetricReadIntervalCommand> {
  return useMetricCommand(setMetricReadIntervalCommand);
}

/** The range every card on the tab shows that has none of its own. */
export function useSetTabRange(): MetricMutation<typeof setTabRangeCommand> {
  return useMetricCommand(setTabRangeCommand);
}

/** A card's own range, which beats the tab's, or null to follow the tab's again. */
export function useSetCardRange(): MetricMutation<typeof setCardRangeCommand> {
  return useMetricCommand(setCardRangeCommand);
}
