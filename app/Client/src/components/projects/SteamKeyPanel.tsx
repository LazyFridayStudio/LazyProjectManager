import {
  describeMetricReadInterval,
  isMetricReadInterval,
  METRIC_READ_INTERVALS,
  type MetricsView,
  type setSteamKeyCommand,
} from '@lpm/shared';
import { useState } from 'react';

import { describeFailure, readFieldProblems } from '../../api/failure-messages.js';
import { formatTimeAgo } from '../../logic/projects/format-project-values.js';
import {
  useMetrics,
  useSetMetricReadInterval,
  useSetSteamKey,
  type MetricMutation,
} from '../../logic/metrics/use-metrics.js';
import { Button, Field, Select, useDisplay } from '../ui/index.js';
import settings from './ProjectSettingsScreen.module.css';
import styles from './WebhooksPanel.module.css';

type KeyMutation = MetricMutation<typeof setSteamKeyCommand>;

/**
 * The project's Steam Web API key, for the figures Steam keeps for whoever has
 * one.
 *
 * Optional, and the tab says so: subscribers, favourites and visitors come
 * without it. A key is pasted once and never shown again, as a webhook's
 * address is — it is the right to ask Steam things as whoever made it, so the
 * server keeps it encrypted and sends it back to nobody. What this shows is
 * only that there is one, and who set it when.
 *
 * Drawn for whoever may change it. Everybody else has nothing to do here, and
 * the Metrics tab already tells them which figures a key would bring.
 */
export function SteamKeyPanel({ slug }: { readonly slug: string }): React.JSX.Element | null {
  const metrics = useMetrics(slug);

  if (!metrics.data?.canManage) {
    return null;
  }

  return <SteamKey view={metrics.data} />;
}

function SteamKey({ view }: { readonly view: MetricsView }): React.JSX.Element {
  const setKey = useSetSteamKey();
  const [isReplacing, setIsReplacing] = useState(false);
  const problems = readFieldProblems(setKey.error);
  const otherProblem =
    setKey.error !== null && problems.key === undefined ? describeFailure(setKey.error) : null;
  const stamp = view.steamKey;

  return (
    <section className={settings.section} aria-label="Metrics">
      <div className={settings.panelHeading}>
        <h2 className={settings.panelTitle}>Metrics</h2>
      </div>

      <ReadInterval view={view} />

      <p className={styles.hint}>
        Steam shows anybody how many subscribers, favourites and visitors a Workshop item has.
        Likes, dislikes, comments and awards come with a Steam Web API key, made at{' '}
        <a href="https://steamcommunity.com/dev/apikey" target="_blank" rel="noreferrer noopener">
          steamcommunity.com/dev/apikey
        </a>
        . It is kept encrypted and never shown again.
      </p>

      {stamp !== null && (
        <p className={styles.hint}>
          A key is set: {stamp.setBy === null ? 'added' : `added by ${stamp.setBy}`}{' '}
          {formatTimeAgo(stamp.setAt)}.
        </p>
      )}

      {stamp === null || isReplacing ? (
        <KeyForm
          projectId={view.project.id}
          setKey={setKey}
          problem={problems.key}
          onCancel={
            isReplacing
              ? () => {
                  setKey.reset();
                  setIsReplacing(false);
                }
              : null
          }
          onSaved={() => {
            setIsReplacing(false);
          }}
        />
      ) : (
        <KeyActions
          projectId={view.project.id}
          setKey={setKey}
          onReplace={() => {
            setIsReplacing(true);
          }}
        />
      )}

      {otherProblem !== null && (
        <p className={styles.problem} role="alert">
          {otherProblem}
        </p>
      )}
    </section>
  );
}

/**
 * How often the project's Workshop items are read: every half hour, hour, 12
 * hours or day. Saved as soon as it is picked, as a choice from a list is
 * everywhere else in settings — there is nothing to type and so nothing to
 * confirm.
 *
 * Only Steam is read on a clock. The board's measures are counted whenever the
 * tab is opened, so this says Steam rather than metrics.
 */
function ReadInterval({ view }: { readonly view: MetricsView }): React.JSX.Element {
  const choose = useSetMetricReadInterval();
  const { showError, showInfo } = useDisplay();
  const shown = choose.isPending ? choose.variables.minutes : view.readEveryMinutes;

  return (
    <Select
      label="Read Steam"
      value={String(shown)}
      disabled={choose.isPending}
      options={METRIC_READ_INTERVALS.map((minutes) => ({
        value: String(minutes),
        label: describeMetricReadInterval(minutes),
      }))}
      onChange={(event) => {
        const minutes = Number(event.target.value);

        if (!isMetricReadInterval(minutes)) return;

        choose.mutate(
          { projectId: view.project.id, minutes },
          {
            onSuccess: () => {
              showInfo(`Steam is read ${describeMetricReadInterval(minutes).toLowerCase()} now.`);
            },
            onError: (error) => {
              showError(describeFailure(error));
            },
          },
        );
      }}
    />
  );
}

/** Where a key is pasted: the first one, or one replacing the key there is. */
function KeyForm({
  projectId,
  setKey,
  problem,
  onCancel,
  onSaved,
}: {
  readonly projectId: string;
  readonly setKey: KeyMutation;
  readonly problem: string | undefined;
  /** Null when there is no key to go back to, so nothing to cancel into. */
  readonly onCancel: (() => void) | null;
  readonly onSaved: () => void;
}): React.JSX.Element {
  const { showInfo } = useDisplay();
  const [typed, setTyped] = useState('');

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        setKey.mutate(
          { projectId, key: typed.trim() },
          {
            onSuccess: () => {
              setTyped('');
              onSaved();
              showInfo('Steam key saved. Every item is read again with it now.');
            },
          },
        );
      }}
    >
      <Field
        label="Steam Web API key"
        placeholder="32 letters and numbers"
        // Pasted once and never shown again, so it is not left where a
        // shoulder, a screenshot or the browser's memory could read it.
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={typed}
        problem={problem}
        onChange={(event) => {
          setTyped(event.target.value);
        }}
      />
      <div className={styles.actions}>
        <Button
          tone="go"
          type="submit"
          busy={setKey.isPending}
          busyLabel="Asking Steam…"
          disabled={typed.trim() === ''}
        >
          Save key
        </Button>
        {onCancel !== null && (
          <Button tone="stop" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

/** What can be done to a key that is set: put another in its place, or take it away. */
function KeyActions({
  projectId,
  setKey,
  onReplace,
}: {
  readonly projectId: string;
  readonly setKey: KeyMutation;
  readonly onReplace: () => void;
}): React.JSX.Element {
  const { askToConfirm, showInfo } = useDisplay();

  const remove = async (): Promise<void> => {
    const said = await askToConfirm({
      question: 'Remove the Steam key?',
      consequence:
        'Likes, dislikes, comments and awards stop being read. The readings already kept stay, and a key can be added again at any time.',
      confirmLabel: 'Remove key',
    });

    if (!said) return;

    setKey.mutate(
      { projectId, key: null },
      {
        onSuccess: () => {
          showInfo('Steam key removed.');
        },
      },
    );
  };

  return (
    <div className={styles.actions}>
      <Button onClick={onReplace}>Replace key</Button>
      <Button
        tone="stop"
        busy={setKey.isPending}
        busyLabel="Removing…"
        onClick={() => {
          void remove();
        }}
      >
        Remove key
      </Button>
    </div>
  );
}
