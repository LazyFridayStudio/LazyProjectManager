import type { ProjectCardType } from '@lpm/shared';
import { useState } from 'react';

import { describeFailure, readFieldProblems } from '../../api/failure-messages.js';
import {
  useCreateCardType,
  useDeleteCardType,
  useMakeCardTypeDefault,
  useMoveCardType,
  useRetireCardType,
  useUpdateCardType,
} from '../../logic/board/use-card-types.js';
import { DEFAULT_PICKABLE_COLOR } from '../../tokens/pickable-colors.js';
import { Button, ColorPicker, Field, Select, useModalDialog } from '../ui/index.js';
import styles from './NewProjectDialog.module.css';

export interface CardTypeDialogProps {
  readonly projectId: string;
  /** The type being changed, or null when one is being made. */
  readonly type: ProjectCardType | null;
  /** Every type the project has, in its order. */
  readonly types: readonly ProjectCardType[];
  readonly onClose: () => void;
}

/**
 * Makes a card type, or changes one: its words, its place in the order, whether
 * it is the default, whether it is still offered, and whether it exists at all.
 *
 * One dialog for both, as a board's is: a name and a prefix are the same fields
 * whether they are being given or changed.
 */
export function CardTypeDialog(props: CardTypeDialogProps): React.JSX.Element {
  const dialog = useModalDialog(props.onClose);

  return (
    <dialog
      {...dialog.dialogProps}
      className={styles.dialog}
      aria-label={props.type === null ? 'New card type' : 'Card type'}
    >
      <TypeFields {...props} onDone={dialog.close} />

      {props.type !== null && (
        <div className={styles.form}>
          <Reorder type={props.type} types={props.types} />
          <MakeDefault type={props.type} onDone={dialog.close} />
          <Retire type={props.type} onDone={dialog.close} />
          <DeleteType type={props.type} types={props.types} onDone={dialog.close} />
        </div>
      )}
    </dialog>
  );
}

interface TypeFieldsProps extends Omit<CardTypeDialogProps, 'onClose'> {
  readonly onDone: () => void;
}

/**
 * The words and the colour, for a new type or an old one.
 *
 * The prefix says plainly that keys already handed out keep theirs, because
 * the question everybody has on changing it is what happens to `ART-208`.
 */
function TypeFields({ projectId, type, onDone }: TypeFieldsProps): React.JSX.Element {
  const { name, setName, prefix, setPrefix, color, setColor, label, setLabel } = useTypeDraft(type);
  const { saving, save } = useSaveCardType(projectId, type);
  const problems = readFieldProblems(saving.error);

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        save({ name, prefix, color, githubLabel: label.trim() === '' ? null : label }, onDone);
      }}
    >
      <h2 className={styles.heading}>{type === null ? 'New card type' : type.name}</h2>

      <div className={styles.pair}>
        <Field
          label="Name"
          autoFocus
          placeholder="Story"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
          }}
          problem={problems.name}
        />
        <Field
          label="Key prefix"
          placeholder="STORY"
          value={prefix}
          onChange={(event) => {
            setPrefix(event.target.value.toUpperCase());
          }}
          hint={
            type === null ? 'The middle of each key.' : 'New cards only. Old keys stay as they are.'
          }
          problem={problems.prefix}
        />
      </div>

      <ColorPicker label="Colour" value={color} onChange={setColor} problem={problems.color} />

      <Field
        label="Repository label"
        placeholder="enhancement"
        value={label}
        onChange={(event) => {
          setLabel(event.target.value);
        }}
        hint="An issue with this label arrives as this type. Leave empty for none."
        problem={problems.githubLabel}
      />

      <Failure error={saving.error} problems={problems} />

      <div className={styles.actions}>
        <Button tone="stop" onClick={onDone}>
          Cancel
        </Button>
        <Button tone="go" type="submit" busy={saving.isPending} busyLabel="Saving…">
          {type === null ? 'Make type' : 'Save type'}
        </Button>
      </div>
    </form>
  );
}

/** What is typed into the fields, starting from the type being changed if any. */
function useTypeDraft(type: ProjectCardType | null) {
  const [name, setName] = useState(type?.name ?? '');
  const [prefix, setPrefix] = useState(type?.prefix ?? '');
  const [color, setColor] = useState(type?.color ?? DEFAULT_PICKABLE_COLOR);
  const [label, setLabel] = useState(type?.githubLabel ?? '');

  return { name, setName, prefix, setPrefix, color, setColor, label, setLabel };
}

/** The words a type is saved with, whether it is being made or changed. */
interface TypeWords {
  readonly name: string;
  readonly prefix: string;
  readonly color: string;
  readonly githubLabel: string | null;
}

/** Makes the type when there is none yet, and changes it when there is. */
function useSaveCardType(projectId: string, type: ProjectCardType | null) {
  const createType = useCreateCardType();
  const updateType = useUpdateCardType();

  return {
    saving: type === null ? createType : updateType,
    save: (words: TypeWords, onDone: () => void): void => {
      if (type === null) {
        createType.mutate({ projectId, ...words }, { onSuccess: onDone });
      } else {
        updateType.mutate({ cardTypeId: type.id, ...words }, { onSuccess: onDone });
      }
    },
  };
}

/** One place earlier or later, which is the order every picker offers them in. */
function Reorder({
  type,
  types,
}: {
  readonly type: ProjectCardType;
  readonly types: readonly ProjectCardType[];
}): React.JSX.Element | null {
  const moveType = useMoveCardType();
  const index = types.findIndex((each) => each.id === type.id);
  const earlier = types[index - 1];
  const later = types[index + 1];

  if (earlier === undefined && later === undefined) {
    return null;
  }

  return (
    <>
      <h3 className={styles.heading}>Order</h3>
      <Failure error={moveType.error} problems={{}} />
      <div className={styles.actions}>
        {earlier !== undefined && (
          <Button
            busy={moveType.isPending}
            busyLabel="Moving…"
            onClick={() => {
              moveType.mutate({ cardTypeId: type.id, beforeCardTypeId: earlier.id });
            }}
          >
            Move before {earlier.name}
          </Button>
        )}
        {later !== undefined && (
          <Button
            busy={moveType.isPending}
            busyLabel="Moving…"
            onClick={() => {
              moveType.mutate({ cardTypeId: type.id, afterCardTypeId: later.id });
            }}
          >
            Move after {later.name}
          </Button>
        )}
      </div>
    </>
  );
}

interface ActionProps {
  readonly type: ProjectCardType;
  readonly onDone: () => void;
}

/**
 * What a new card starts as, and what an issue whose labels name no type
 * becomes.
 */
function MakeDefault({ type, onDone }: ActionProps): React.JSX.Element | null {
  const makeDefault = useMakeCardTypeDefault();

  if (type.isDefault) {
    return (
      <p className={styles.explanation}>
        This is the default: a new card starts as it, and so does an issue whose labels name no
        type.
      </p>
    );
  }

  if (type.retired) {
    return null;
  }

  return (
    <>
      <h3 className={styles.heading}>Default</h3>
      <p className={styles.explanation}>
        A new card starts as the default type, and so does an issue whose labels name no type.
      </p>
      <Failure error={makeDefault.error} problems={{}} />
      <div className={styles.actions}>
        <Button
          busy={makeDefault.isPending}
          busyLabel="Changing…"
          onClick={() => {
            makeDefault.mutate({ cardTypeId: type.id }, { onSuccess: onDone });
          }}
        >
          Use as the default
        </Button>
      </div>
    </>
  );
}

/**
 * Stops offering a type, or offers it again.
 *
 * Nothing about a card changes either way, which is why this is the gentle
 * answer to a type nobody wants any more.
 */
function Retire({ type, onDone }: ActionProps): React.JSX.Element | null {
  const retire = useRetireCardType();

  if (type.isDefault) {
    return null;
  }

  return (
    <>
      <h3 className={styles.heading}>{type.retired ? 'Retired' : 'Retire'}</h3>
      <p className={styles.explanation}>
        {type.retired
          ? 'Not offered for new cards, and no issue arrives as it. Its cards keep it.'
          : 'Stop offering it for new cards and issues. The cards that are it keep it.'}
      </p>
      <Failure error={retire.error} problems={{}} />
      <div className={styles.actions}>
        {type.retired ? (
          <Button
            tone="go"
            busy={retire.isPending}
            busyLabel="Working…"
            onClick={() => {
              retire.mutate({ cardTypeId: type.id, retired: false }, { onSuccess: onDone });
            }}
          >
            Put it back in use
          </Button>
        ) : (
          <Button
            tone="stop"
            busy={retire.isPending}
            busyLabel="Working…"
            onClick={() => {
              retire.mutate({ cardTypeId: type.id, retired: true }, { onSuccess: onDone });
            }}
          >
            Retire type
          </Button>
        )}
      </div>
    </>
  );
}

/**
 * Deletes a type for good, once its cards have somewhere to go.
 *
 * Asks for another type only when cards are this one: a type nothing is can
 * simply go. Their keys stay what they were.
 */
function DeleteType({
  type,
  types,
  onDone,
}: ActionProps & { readonly types: readonly ProjectCardType[] }): React.JSX.Element | null {
  const others = types.filter((other) => other.id !== type.id && !other.retired);
  const [destination, setDestination] = useState(others[0]?.id ?? '');
  const deleteType = useDeleteCardType();
  const problems = readFieldProblems(deleteType.error);

  if (type.isDefault) {
    return null;
  }

  return (
    <>
      <h3 className={styles.heading}>Delete</h3>
      <p className={styles.explanation}>
        {type.cardCount === 0
          ? 'No card is this type, so it can go. It does not come back.'
          : 'Its cards become the type chosen here and keep their keys. The type does not come back.'}
      </p>

      {type.cardCount > 0 && (
        <Select
          label="Its cards become"
          options={others.map((other) => ({ value: other.id, label: other.name }))}
          value={destination}
          onChange={(event) => {
            setDestination(event.target.value);
          }}
          problem={problems.moveCardsToCardTypeId}
        />
      )}

      <Failure error={deleteType.error} problems={problems} />

      <div className={styles.actions}>
        <Button
          tone="stop"
          busy={deleteType.isPending}
          busyLabel="Deleting…"
          onClick={() => {
            deleteType.mutate(
              {
                cardTypeId: type.id,
                moveCardsToCardTypeId: type.cardCount === 0 ? null : destination,
              },
              { onSuccess: onDone },
            );
          }}
        >
          Delete type
        </Button>
      </div>
    </>
  );
}

/** A failure no field owns, said under the form. */
function Failure({
  error,
  problems,
}: {
  readonly error: Error | null;
  readonly problems: Readonly<Record<string, string | undefined>>;
}): React.JSX.Element | null {
  if (error === null || Object.keys(problems).length > 0) {
    return null;
  }

  return (
    <p className={styles.problem} role="alert">
      {describeFailure(error)}
    </p>
  );
}
