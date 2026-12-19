import type { ProjectCardType, ProjectSummary } from '@lpm/shared';
import { useState } from 'react';

import { describeFailure } from '../../api/failure-messages.js';
import { useMay } from '../../logic/auth/use-identity.js';
import { useCardTypes } from '../../logic/board/use-card-types.js';
import { Button, ButtonIcon, PencilIcon, PlusIcon } from '../ui/index.js';
import { CardTypeDialog } from './CardTypeDialog.js';
import styles from './CardTypesPanel.module.css';
import settingsStyles from './ProjectSettingsScreen.module.css';

/**
 * What a card in this project can be: the types, their colours, the prefix each
 * gives a key and the repository label each answers to.
 *
 * In settings rather than on the board, because a type is a decision about the
 * whole project and not a thing done to a card. Shaping them asks
 * `project.manageCardTypes`; anybody who can open settings can read them.
 */
export function CardTypesPanel({ project }: { project: ProjectSummary }): React.JSX.Element {
  const may = useMay();
  const types = useCardTypes(project.slug);
  // `'new'`, a type being changed, or nothing open.
  const [open, setOpen] = useState<ProjectCardType | 'new' | null>(null);
  const canManage = may('project.manageCardTypes') && project.archivedAt === null;
  const all = types.data?.cardTypes ?? [];

  return (
    <section className={settingsStyles.section} aria-label="Card types">
      <div className={settingsStyles.panelHeading}>
        <h2 className={settingsStyles.panelTitle}>Card types</h2>

        {canManage && (
          <span className={settingsStyles.headingAction}>
            <Button
              tone="go"
              aria-label="New type"
              title="New type"
              onClick={() => {
                setOpen('new');
              }}
            >
              <ButtonIcon>
                <PlusIcon size={14} />
              </ButtonIcon>
            </Button>
          </span>
        )}
      </div>

      <p className={settingsStyles.message}>
        What a card can be. A card keeps the key it was given whatever its type is called later.
      </p>

      {types.isError && (
        <p className={settingsStyles.problem} role="alert">
          {describeFailure(types.error)}
        </p>
      )}

      <ul className={settingsStyles.rows}>
        {all.map((type) => (
          <li key={type.id} className={settingsStyles.row}>
            <span
              className={styles.dot}
              style={{ '--type-color': type.color } as React.CSSProperties}
              aria-hidden
            />
            <span className={type.retired ? styles.retiredName : styles.name}>{type.name}</span>
            <span className={styles.facts}>{describeType(type)}</span>

            {canManage && (
              <Button
                aria-label="Edit"
                title="Edit"
                onClick={() => {
                  setOpen(type);
                }}
              >
                <ButtonIcon>
                  <PencilIcon size={14} />
                </ButtonIcon>
              </Button>
            )}
          </li>
        ))}
      </ul>

      {open !== null && (
        <CardTypeDialog
          projectId={project.id}
          type={open === 'new' ? null : open}
          types={all}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </section>
  );
}

/** `ART · bug label · default · 12 cards`: the short facts a row carries. */
function describeType(type: ProjectCardType): string {
  return [
    type.prefix,
    type.githubLabel === null ? null : `${type.githubLabel} label`,
    type.isDefault ? 'default' : null,
    type.retired ? 'retired' : null,
    `${String(type.cardCount)} ${type.cardCount === 1 ? 'card' : 'cards'}`,
  ]
    .filter((fact) => fact !== null)
    .join(' · ');
}
