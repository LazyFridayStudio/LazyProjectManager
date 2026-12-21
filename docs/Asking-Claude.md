# Asking Claude to work the board

An agent reaches this install the way the app does: two endpoints, a key, and
the same permissions a person has. There is nothing to install and no bridge to
run — this page is the whole of what an assistant needs to be told.

Give it to Claude by pasting the link, or keep a copy beside your work.

---

## Before anything

Make an agent and give it a key: **Users → Agents → New agent**, then **New
key**. The secret is shown once.

**Put it on the project**, on that project's Settings — under _Put somebody, or
a team, on this project_. This is the step that is easy to miss: a permission
group says what it may do, and being on the project says where. An agent with
every permission and no project sees an empty list and no error.

**Give it a permission group** on Users → Agents → Permissions. A new agent can
read and take no action at all. Sorting a board needs `card.link` — that is what
gathering a card under a legend asks for, and it is not `card.update` as you
might expect. **Board and cards** holds it.

A group can **deny** as well as allow, and a deny wins. A group that allows
`card.link` and denies `board.viewList` leaves an agent able to file cards it
cannot read, which reads as broken and is the group doing exactly what it says.
If something is refused after you granted a group, look at that group's rules
before looking anywhere else.

Then check the key works:

```bash
curl -s -H "Authorization: Bearer lpm_…" http://your-install/api/q/identity.me
```

That should come back as the agent's name, not yours.

---

## The two endpoints

Everything the app can do goes through these, and so does the agent.

```bash
# Ask something. Read-only.
curl -s -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/q/board.view?slug=saltmarsh"

# Do something. Changes things.
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" \
  -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","cardId":"…","isLegend":true}' \
  "$LPM_URL/api/c/board.setLegend"
```

**A query answers `{ ok, etag, data }`.** What you want is `data`.

**A command answers `{ ok, id }`,** and takes a `commandId` — a uuid you
generate, one per attempt. It is what makes a retry safe: send the same one
twice and the second is a no-op rather than a second card. **Generate a new one
for every distinct action.** Reusing one is the mistake that looks like success
and does nothing.

A refusal is an answer. `403` means the agent has not been given that
permission — the reply names it, as `Not permitted to card.link.` — and `404`
means it cannot reach that project at all. Neither is a bug to work around:
somebody has to grant it, and the message says which of the two to fix.

---

## When the answer is not JSON

This install is often reached through a Cloudflare tunnel, and Cloudflare can
answer a request before it ever arrives. When that happens the reply is a **web
page rather than JSON**, and no amount of retrying or rephrasing will change it.

**Tell whoever asked, and stop.** This is not something to work around.

How to tell them apart:

| What came back                                                            | What it means                                    |
| ------------------------------------------------------------------------- | ------------------------------------------------ |
| `{"ok":false,"code":"FORBIDDEN","message":"Not permitted to card.link."}` | The app. The agent needs that permission         |
| `{"ok":false,"code":"NOT_FOUND",...}`                                     | The app. The agent is not on that project        |
| HTML, or a `302` to a login page                                          | Cloudflare Access is in front of the API         |
| A `403` with a Cloudflare page and no permission named                    | Bot protection challenged the request            |
| `524`                                                                     | Cloudflare gave up waiting, at about 100 seconds |

The app's own refusals are always JSON and always name what was refused. If the
message does not name a permission, it did not come from the app, and the fix is
in a Cloudflare setting rather than in the request.

`429` is the app, and is different: it means too many calls too quickly. Wait,
then carry on. Commands are limited to 300 a minute and queries to 1200.

---

## What a legend is

A **legend** is a card that gathers other cards. It is a container: it says what
a clump of work is called, and the work itself is the cards under it. Nobody
finishes a legend, and it is deliberately never raised as an issue on a
connected repository.

Any card can become one. A card can sit under one legend at a time.

---

## Sorting a board into legends

This is the errand. Read every card, decide the groupings, make a legend for
each, and put the cards under it.

### 1. Read the board

```bash
curl -s -H "Authorization: Bearer $LPM_KEY" "$LPM_URL/api/q/board.view?slug=saltmarsh" | jq '.data'
```

Each list holds `cards`, and each card carries what you need to decide:

| Field      | What it tells you                                                         |
| ---------- | ------------------------------------------------------------------------- |
| `id`       | What commands take                                                        |
| `cardKey`  | `SLTM-TASK-12`. What `putUnderLegend` takes, and what people say out loud |
| `title`    | What the work is                                                          |
| `type`     | `{ id, name, color }`, one of the project's own types                     |
| `isLegend` | Whether it is already a container                                         |
| `gathers`  | What is already under it, empty for anything that is not a legend         |

Cards already inside a legend appear in that legend's `gathers`. **Leave them
where they are** unless the grouping is plainly wrong — somebody put them there.

Use `projects.list` first if you do not know the slug.

### 2. Decide the groupings

This is the part that is judgement, not API calls. Group by the thing the work
is _about_ — a set, a character, a system, a milestone — not by which list a
card is in. A list is where a card is up to; a legend is what it belongs to.

Say the grouping in words before making anything, and let somebody agree with it.
Undoing a mis-sorted board is a card at a time.

### 3. Make a legend

Either promote a card that is already the obvious umbrella:

```bash
-d '{"commandId":"<uuid>","cardId":"<id>","isLegend":true}'  → /api/c/board.setLegend
```

Or make a new card and promote it:

```bash
-d '{"commandId":"<uuid>","projectId":"<id>","listId":"<id>","title":"Harbour set"}'
  → /api/c/board.createCard        # answers { ok, id }; the project's default type

-d '{"commandId":"<uuid>","cardId":"<the id it answered>","isLegend":true}'
  → /api/c/board.setLegend
```

`projectId` and the lists come from `board.view`. A legend usually belongs in
the first list, because it is not itself work in progress.

### 4. Put the cards under it

One card at a time, **by the legend's key rather than its id**:

```bash
-d '{"commandId":"<uuid>","cardId":"<the card>","legendKey":"SLTM-TASK-4"}'
  → /api/c/board.putUnderLegend
```

`"legendKey": null` takes a card back out of whatever legend it is in. There is
no second command for releasing one.

### 5. Read it back

```bash
curl -s -H "Authorization: Bearer $LPM_KEY" "$LPM_URL/api/q/board.view?slug=saltmarsh" \
  | jq '.data.lists[].cards[] | select(.isLegend) | {key: .cardKey, title, under: [.gathers[].cardKey]}'
```

Check the shape before saying it is done. A command that answered `{ ok: true }`
did what it was asked; whether what it was asked was right is a different
question, and this is how you find out.

Every step on this page was run against a real install before it was written
down, which is how two of them got corrected.

---

## Putting a file somewhere

A file is the one thing that is not a single command, because the bytes have to
go somewhere the envelope cannot carry them. It is three requests, and the middle
one is a third address — `/api/f/{id}`, which is neither `/api/c/` nor `/api/q/`
and takes the same key.

```bash
# 1. Ask for somewhere to put it. Needs `file.upload`, and being on the project.
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","target":{"kind":"cardAttachment","cardId":"<a card>"},
       "filename":"crane.png","mime":"image/png","bytes":40321}' \
  "$LPM_URL/api/c/files.requestUpload"
# {"ok":true,"id":"<fileId>","uploadUrl":"/api/f/<fileId>"}

# 2. Send the bytes to the address it answered with.
curl -s -X PUT -T crane.png -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/f/<fileId>"

# 3. Say it arrived. The server reads the real size and type back out of the
#    store, because what turned up is a better authority than what claimed to be
#    sending.
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","fileId":"<fileId>"}' \
  "$LPM_URL/api/c/files.confirmUpload"
```

Two things to know, both of which look like something else when they happen:

- **Step 2 has to say how large it is.** The store is written to without
  buffering the file, so a request with no `content-length` is refused with
  _"That upload did not say how large it is."_ `curl -T` sets it; a chunked body
  or a piped `--data-binary @-` does not.
- **Skipping step 3 leaves the file pending**, which shows as nothing at all on
  the card. The upload did not fail; it was never finished.

---

## Moving a card

The other errand a board gets asked for, and the one command whose body is
easiest to guess wrong.

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","cardId":"<the card>","toListId":"<the list>"}' \
  "$LPM_URL/api/c/board.moveCard"
```

**`toListId`, not `listId`.** `board.createCard` above takes `listId`, and it is
the nearest example on this page — copying it here sends a body that is refused.

**A position is a neighbour, not a number.** `beforeCardId` and `afterCardId`
say which card to land above or below, and both absent means the end of the
list. An index would mean something different by the time it arrived, because
somebody else may have dropped a card above it.

```bash
-d '{"commandId":"<uuid>","cardId":"<id>","toListId":"<id>","afterCardId":"<the card to sit under>"}'
```

The lists and their ids come from `board.view`. A move respects the
work-in-progress limit, so a full list refuses one — that refusal is the app's
and names what it hit.

## A project with more than one board

A project can keep several boards — a sprint, one part of the work — each with
lists of its own. `board.view?slug=…` answers with the **main board**, the
first one, and names every board in `boards` (`id`, `name`, `openCards`). Ask
for another by id:

```bash
curl -s -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/q/board.view?slug=saltmarsh&boardId=<a board id>" | jq '.data.boardId'
```

`.data.boardId` says which board answered: an id that is not one of the
project's boards in use answers with the main board rather than an error, so
check it before acting on what came back. `board.taskList` takes the same
`boardId`.

`board.moveCard` moves a card within its own board, so a `toListId` on another
board is not found. Sending a card to another board is its own command, and
lands it on the list there with the same name, or on the first list when there
is none; a finished card stays finished:

```bash
-d '{"commandId":"<uuid>","cardId":"<id>","toBoardId":"<the board>"}'  → /api/c/board.moveCardToBoard
```

Boards are made, renamed, reordered and removed with `board.createBoard`
(`projectId`, `name`, and `copyListsFrom` for the board whose lists it starts
with), `board.updateBoard`, `board.moveBoard` (moving one first makes it the
main board) and `board.archiveBoard`, which needs `moveCardsToBoardId` when the
board still has cards. New issues from a connected repository arrive on the main
board; a linked card on any board closes onto that board's own Done list.

### Lists that close cards, and Done

Every list in `board.view` carries two switches:

- `closesCards`: a card that lands on it is closed by arriving there.
- `finishesCards`: the cards it closes are **done**. Only a list that closes
  cards can have this on.

A new board's Done has both on; Backlog, In progress and Ready for review have
neither. A Won't do column has `closesCards` only: its cards are closed, drawn
with a "Closed" tag in the list's colour, and they are not done. A card on a
Done list gets a green "Done" tag, and only landing on a Done list fires
`card.finished`.

Switch them with `board.updateList` (`listId`, `closesCards`, `finishesCards`),
or when the list is made with `board.createList`. The cards already on the
list close or open again with `closesCards`. Sending `finishesCards: true`
switches `closesCards` on too, and `closesCards: false` switches `finishesCards`
off. A board always keeps at least one Done list, so switching the last one
off, or archiving it, is refused with a 422 on `finishesCards`. Make another
list Done first.

```bash
-d '{"commandId":"<uuid>","listId":"<id>","closesCards":true}'  → /api/c/board.updateList   # Won't do
-d '{"commandId":"<uuid>","listId":"<id>","finishesCards":true}'  → /api/c/board.updateList # Done
```

Making and removing boards is shaping the board, the same permission as adding a
list (`board.manageList`), and moving a card to another board is `card.move`. An
agent starts holding neither: a 403 naming one of them means the agent's
permission group needs it allowed, which is a person's decision in Permissions,
not something to work around.

## A card's type

Each project keeps its own card types. A new project starts with Art, Task, Bug
and Build, with Task as the default, and the people running it can add, rename
and retire them. A type is named **by id**, never by its name, because a rename
must not change which type a card is:

```bash
curl -s -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/q/board.cardTypes?slug=saltmarsh" | jq '.data.cardTypes'
# [{ id, name, color, prefix, githubLabel, isDefault, retired, cardCount }, ...]

-d '{"commandId":"<uuid>","projectId":"<id>","listId":"<id>","title":"Gulls","cardTypeId":"<a type id>"}'
  → /api/c/board.createCard        # leave cardTypeId out for the default
-d '{"commandId":"<uuid>","cardId":"<id>","cardTypeId":"<a type id>"}'
  → /api/c/board.updateCard
```

A **retired** type is still listed and its cards keep it, but no card can be
made as it or changed to it. That refusal is a 422 on `cardTypeId`, so pick a
type with `"retired": false`. The prefix only names keys still to be made:
changing a card's type, or a type's prefix, never changes a key already given.

A caller written before types were the project's own can still send `"type"`
with a word instead of `cardTypeId`: `bug`, `art`, or any type's prefix or name,
ignoring case. A word that names no type is a 404 rather than the default, and
`cardTypeId` wins when both are sent. New callers should use the id.

Shaping the types is `board.createCardType`, `board.updateCardType`,
`board.moveCardType`, `board.retireCardType` (`retired: true` or `false`),
`board.makeCardTypeDefault` and `board.deleteCardType`. A type that still has
cards needs `moveCardsToCardTypeId` before it can be deleted. These need
`project.manageCardTypes`, a lead's permission. An agent does not start with
it.

## Webhooks: telling Discord, Slack or anything else about cards

A project can have any number of webhooks. Each is a **kind** — `discord`,
`slack` or `json` — an address, and **rules**. A rule is one sentence: when
this happens to a card (`event`), to these cards (`filters`), tell this place
(`target`), in these words (`template`).

| `event`         | When                                                                          |
| --------------- | ----------------------------------------------------------------------------- |
| `card.created`  | A card is made, by hand or by a repository sync (not one that arrives closed) |
| `card.moved`    | A card moves to another list, on its board or onto another board              |
| `card.finished` | A card is done: it lands on a Done list from any other list, not on Won't do  |
| `card.updated`  | A card's fields are edited. Only fields that really changed count             |

| `filters` (each `null` for any) | Means                                                                     |
| ------------------------------- | ------------------------------------------------------------------------- |
| `boardIds`                      | Only cards on these boards                                                |
| `cardTypeIds`                   | Only cards of these types                                                 |
| `fromLists`, `toLists`          | `card.moved`: list **names**, ignoring case, on any board                 |
| `fields`                        | `card.updated` only: `title`, `priority`, `assigneeId`, `dueOn` and so on |

| `target`           | Goes to                                                                       |
| ------------------ | ----------------------------------------------------------------------------- |
| `channel`          | The webhook's own channel (the default)                                       |
| `posts`            | Each post the card is linked to that this webhook can reply in; none, nothing |
| `postsElseChannel` | Those posts, or the channel when there are none                               |

`template` is `null` for the event's own words, or text with placeholders:
`{{card.key}}`, `{{card.title}}`, `{{card.type}}`, `{{card.priority}}`,
`{{card.url}}`, `{{card.link}}` (the key as a link), `{{card.createdAt}}`,
`{{card.reporter}}`, `{{board.name}}`, `{{board.tag}}` (the board in brackets,
only when the project has more than one), `{{list.from}}`, `{{list.to}}`,
`{{actor.name}}`, `{{project.name}}`, `{{changes}}`, and, in a post,
`{{parts.summary}}`, `{{parts.left}}`, `{{parts.done}}` and `{{parts.total}}`
(counted over every card linked to the same post). A placeholder that is not one
is a 422. Each platform gets its own markup: Discord's markdown, Slack's mrkdwn,
plain text for `json`. Titles are escaped, and nobody is ever pinged.

Making one, with a rule, is **`webhook.manage`** — leads and owners. An agent
does not start with it:

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","projectId":"<id>","name":"Studio Discord","kind":"discord",
       "url":"https://discord.com/api/webhooks/<id>/<token>",
       "rules":[{"event":"card.finished","target":"posts"}]}' \
  "$LPM_URL/api/c/webhooks.create"
# { ok, id }  — and, for a json webhook only, `secret`, shown this once
```

Every rule field but `event` may be left out: `filters` defaults to none,
`target` to `channel`, `template` to the event's own words and `enabled` to
`true`. A fuller rule:

```json
{
  "event": "card.moved",
  "filters": { "fromLists": ["Backlog"], "toLists": ["In progress"] },
  "target": "postsElseChannel",
  "template": "{{card.link}} is being worked on by {{actor.name}}"
}
```

A Discord webhook is checked with Discord before it is kept: an address Discord
does not know is a 422 on `url`, and nothing is stored. Slack and JSON webhooks
cannot be checked that way; send them a test. A Slack webhook is told its
channel as `channelId` (`C0123ABCD`, from any message's link there) — Slack will
not say, and without it the webhook cannot reply in threads, so a `posts` rule
on one is a 422.

The rest:

```bash
-d '{"commandId":"<uuid>","webhookId":"<id>","name":"…","url":"…","channelId":"…","enabled":false}'
  → /api/c/webhooks.update        # only what is sent changes; switching off drops what is waiting
-d '{"commandId":"<uuid>","webhookId":"<id>"}'  → /api/c/webhooks.test          # to the channel, now
-d '{"commandId":"<uuid>","webhookId":"<id>"}'  → /api/c/webhooks.rotateSecret  # json only; new `secret`
-d '{"commandId":"<uuid>","webhookId":"<id>"}'  → /api/c/webhooks.remove
-d '{"commandId":"<uuid>","webhookId":"<id>","rule":{…}}'  → /api/c/webhooks.addRule
-d '{"commandId":"<uuid>","ruleId":"<id>","rule":{…}}'     → /api/c/webhooks.updateRule  # replaces it whole
-d '{"commandId":"<uuid>","ruleId":"<id>"}'                → /api/c/webhooks.removeRule

curl -s -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/q/webhooks.list?projectId=<id>" | jq '.data.webhooks'
# [{ id, name, kind, enabled, host, remoteName, channelId, signed, createdAt,
#    lastSentAt, waiting, lastFailure: { at, reason, target } | null,
#    rules: [{ id, event, filters, target, template, enabled }] }]
```

An address is kept encrypted and **nothing ever returns it** — not
`webhooks.list`, not the audit log — and neither is a JSON webhook's secret, so
keep your own copy. Listing is `project.view`. `lastFailure` is the last message
the platform would not take, and where it was going, until one goes through.
`webhooks.test` answers once the platform has, and a refusal is a 422 in the
platform's own words.

A `json` webhook is sent the whole happening — `event`, `occurredAt`, `project`,
`board`, `card`, `list`, `actor`, `changes`, `post`, `parts` — with the
rendered `text` beside it. Each is signed: `X-LPM-Signature: sha256=<hex>` is an
HMAC-SHA256, with the secret, of `X-LPM-Timestamp`, a dot and the body exactly
as sent; `X-LPM-Event` and `X-LPM-Delivery` say what and which.

### Linking a card to the post it answers

A card can be linked to the Discord forum posts and Slack threads it answers.
Linking takes the post's address, as **Copy Link** (Discord) or **Copy link**
(Slack, on the thread's first message or any reply) gives it. A `ptb.` or
`canary.` host, `discordapp.com` and a trailing message id are accepted for
Discord; a reply's `thread_ts` names its thread for Slack. They are stored as
`https://discord.com/channels/<server>/<post>` and
`https://<workspace>.slack.com/archives/<channel>/p<ts>`:

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","cardId":"<the card>","url":"https://discord.com/channels/<server id>/<post id>"}' \
  "$LPM_URL/api/c/board.linkPost"

-d '{"commandId":"<uuid>","cardId":"<the card>","url":"<the same address>"}'  → /api/c/board.unlinkPost
```

Both are **`card.update`**, the permission for editing a card. Linking a post
twice, or unlinking one that is not linked, succeeds and changes nothing. An
address that is not a post is a 422 on `url`. `board.cardDetail` names them in
`posts` (`url`, `platform`, `linkedAt`), and `hasWebhooks` says whether the
project has a webhook switched on. Without one, links are kept and nothing is
said.

A Discord webhook replies in Discord posts on its own server; a Slack webhook in
threads in its own channel; a JSON webhook is sent every post.

### The example: a finished card tells the Discord posts it answers

One Discord webhook on the forum channel, with one rule — `card.finished` to
`posts`, in the usual words — is the whole of it. Made as above, then each card
linked to the post it answers. When the card is finished each post gets one
message:

```
✅ **Done:** Gulls steal the bread
1 of 2 parts of this post is done. Still to do:
• Bread respawns
```

and, when the last part is finished, that all of them are. Do not post in the
thread yourself to say a card is done: finishing the card is what says it.

## Metrics: how what a project put out there is doing

A project's Metrics tab measures its own board and tracks its Steam Workshop
items. One reading a day is kept for each, and every reading of the last three
days, so the history starts the day it is added: Steam keeps none, and the
board's past is not worked out backwards.

A board measure is added with **`metric.manage`** — leads and owners. `measure`
is one of `boardOpenClosed`, `boardInProgress`, `boardLongestInProgress`,
`boardClosedThisWeek`, `boardBlocked` or `boardOverdue`, and `boardId` is one
board or `null` for every board in the project:

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","projectId":"<id>","measure":"boardLongestInProgress","boardId":null}' \
  "$LPM_URL/api/c/metrics.addBoardMeasure"
```

The same measure of the same board twice is the first one again. A board not in
the project, or archived, is a 404. In progress means past the board's first
list and not closed; its days count from when the card last left that list.

Tracking takes links or ids, up to fifty at a time, and is
**`metric.manage`** — leads and owners:

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","projectId":"<id>",
       "items":["https://steamcommunity.com/sharedfiles/filedetails/?id=3826865706","3832843406"]}' \
  "$LPM_URL/api/c/metrics.track"
```

Every item is checked with Steam before anything is kept. One Steam does not
show is a 422 on `items` naming it, and none of them is tracked; text that is
not a link or an id is a 422 on `items.<n>`. An item already tracked is skipped.

The Workshop overview adds up every item the project tracks. There is one per
project, added with `metrics.addOverview` (`{ "projectId": "<id>" }`,
`metric.manage`); adding it again is the first one again. Its `source` is
`steamOverview`, its `scope` says how many items it adds up (`12 items`), its
`url` is `null`, and its figures, line and history are the items' added
together. Each item counts from its first reading backwards, so tracking another
one is not drawn as growth. Steam is never asked about the overview itself.

The tab is a grid, laid out once for the whole project. Each block sits at a
`column` and a `row`, counted from 0, and covers `width` columns and `height`
rows. Blocks can leave gaps between them but never overlap. `metrics.list`
gives the blocks in reading order (across each row, top to bottom). A block
that hasn't been placed yet, such as a new one, has `column` and `row` of
`null`; the tab lays it under the placed blocks, in the first gap it fits.

Besides what it measures, a tab can hold five kinds of layout block, in
`layoutBlocks`:

| Kind              | What it is                                     | Width | Height | Starts as |
| ----------------- | ---------------------------------------------- | ----- | ------ | --------- |
| `divider`         | A dashed line, its `text` a label at the start | 1–12  | 1      | 4 × 1     |
| `verticalDivider` | A dashed line down the gap between columns     | 1     | 1–40   | 1 × 4     |
| `heading`         | A section title; `text` is required            | 1–12  | 1–2    | 2 × 1     |
| `note`            | A few lines of `text` (500 characters at most) | 1–6   | 1–8    | 1 × 2     |
| `goal`            | One figure of one block against a `target`     | 1–4   | 1–8    | 1 × 2     |

A `verticalDivider` covers no cell. Its `column` (1–11) is the column whose
left edge it runs down, so it sits beside whatever is in that cell and the
cell to its left, and both keep their full width. Its `text` must be empty.

A measure is 1–4 by 2–8 and starts 1 × 4. All of them are `metric.manage`.
`metrics.addLayoutBlock` takes `{ projectId, kind, text, width?, goal? }`;
`width` is clamped to what the kind may be. A goal must have
`goal: { metricId, figure, target }` and nothing else may; a goal aimed at a
block not on this project's tab is a 404. `metrics.editLayoutBlock` takes
`{ blockId, text, goal? }` and keeps the kind, cell and size.
`metrics.removeLayoutBlock` takes `{ blockId }` and deletes it outright: a
layout block is not binned. A goal goes with the block it aims at, to the bin
and back.

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","projectId":"<id>","kind":"goal","text":"",
       "goal":{"metricId":"<id>","figure":"subscribers","target":30000}}' \
  "$LPM_URL/api/c/metrics.addLayoutBlock"
```

`metrics.arrange` (`metric.manage`) sets every block's cell and size, measures
and layout blocks alike, by `blockId`. A block left out loses its cell and is
laid at the foot of the tab. An id not in the project is a 404. The same id
twice, a size its kind may not be, a block past column 12 (`column + width` over
12), two blocks covering the same cell, or a vertical divider in column 0 is a
422:

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","projectId":"<id>",
       "blocks":[{"blockId":"<metric id>","column":0,"row":0,"width":2,"height":4},
                 {"blockId":"<divider id>","column":0,"row":4,"width":12,"height":1}]}' \
  "$LPM_URL/api/c/metrics.arrange"
```

```bash
curl -s -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/q/metrics.list?slug=<project slug>" | jq '.data'
# { project, canManage, steamKey: { setAt, setBy } | null, readEveryMinutes, range,
#   boards: [{ id, name }],
#   metrics: [{ id, source, externalId, title, pictureUrl, url, boardId, scope,
#               cards: [{ id, key, title, days }], trackedAt, readAt,
#               lastFailure: { at, reason } | null, figures, range, line: [{ at, value }],
#               change, column, row, width, height }],  — in reading order
#   layoutBlocks: [{ id, kind, text, goal: { metricId, figure, target } | null,
#                    column, row, width, height }] }  — in reading order

curl -s -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/q/metrics.history?metricId=<id>" | jq '.data'
# { metricId,
#   readings: [{ day: "2026-12-19", figures: { subscribers, … } }, …],  — a day each, oldest first
#   samples: [{ at: "2026-12-20T10:30:00.000Z", figures: { … } }, …] }  — every reading, last 3 days

-d '{"commandId":"<uuid>","metricId":"<id>"}'  → /api/c/metrics.remove  # to the bin, readings and all
-d '{"commandId":"<uuid>","metricId":"<id>"}'  → /api/c/metrics.readNow  # read it again now
```

`metrics.readNow` (`metric.manage`) reads a block there and then instead of
waiting for its turn: a Workshop item asks Steam, the overview asks Steam about
every item it adds up (in one request), and a board measure is counted again.
When Steam doesn't answer, it is a 422 whose message is Steam's reason, and the
block's `lastFailure` says the same.

`figures` holds `subscribers`, `lifetimeSubscribers`, `favourites`,
`lifetimeFavourites` and `visitors` for any item, and `likes`, `dislikes`,
`comments` and `awards` only once the project has a Steam key. A figure that was
never read is absent, not nought. `line` is the headline figure (subscribers for
an item) over the range the block shows, oldest first: a point a day (`at` is
`2026-12-19`) over days, or every reading (`at` is a moment) over minutes.
`change` is `{ change, since, isWholeWindow }` over the same range — the latest
reading less the one the range opens on, with `isWholeWindow` false while the
item has less history than that — or `null` with nothing to measure against.

The range a block shows is its own `range`, or the tab's `range` when its own
is `null`. Either is one of `30m`, `1h`, `12h`, `1d`, `7d`, `30d` (what a tab
that never chose shows), `90d` or `all`. A range shorter than `readEveryMinutes`
is drawn over the shortest one at least as long, so a tab set to `30m` and read
hourly shows the last hour. `metrics.setTabRange` (`metric.manage`) sets the
tab's; `metrics.setCardRange` (`metric.manage`) sets one block's, and `null`
makes it follow the tab's again. Any other range is a 422 on `range`, and
either command on an archived project is a 422:

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","projectId":"<id>","range":"30m"}' \
  "$LPM_URL/api/c/metrics.setTabRange"

curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","metricId":"<id>","range":"all"}' \
  "$LPM_URL/api/c/metrics.setCardRange"
```

A board measure's `figures` are worked out when it is asked for: `openCards`
and `closedCards`, `cardsInProgress`, `daysInProgress` (the longest),
`closedThisWeek`, `blockedCards` or `overdueCards`. Its `url` is `null`,
`scope` is the board's name or `All boards`, and `cards` names up to five cards
behind the number, the one it is about first, with `days` in progress, late or
since closing (`null` for blocked). `cards` is empty for a reader without
`card.view`.

The key is a Steam Web API key from steamcommunity.com/dev/apikey, set with
`metrics.setSteamKey` (`"key": null` removes it). Steam is asked about it first,
and one it refuses is a 422 on `key`. **Nothing ever returns it** — `steamKey`
says only that there is one, who set it and when. Reading the tab is
`metric.view`, which everybody on the project has.

Steam is read every hour unless the project chose otherwise. `readEveryMinutes`
says which, and `metrics.setReadInterval` changes it to `30`, `60`, `720` or
`1440` (any other number is a 422 on `minutes`). Every item's next read moves to
its last read plus the new interval. Board measures are counted whenever they
are asked for, so the interval is only Steam's.

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","projectId":"<id>","minutes":720}' \
  "$LPM_URL/api/c/metrics.setReadInterval"
```

## Finding a card by what it says

`board.view` and `board.taskList` take `search`, the same box the Tasks screen
has. It matches a card whose title or description contains the text, ignoring
case, or whose key is the text or ends with it after a dash — so `31` finds
`DRCH-ART-31` and not `ART-131` or `ART-310`. A legend stays when a card under it
matches. Up to 100 characters.

```bash
curl -s -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/q/board.view?slug=saltmarsh&search=31" | jq '.data.lists[].cards[].cardKey'
```

A searched board still gives each list's `count` as every open card on it,
because that is what the work-in-progress limit counts; only `cards` narrows.
`board.taskList` adds `total`, every card on the board, beside the rows that
matched. It also combines with `boardId`.

A card synced with a GitHub issue carries it in `board.cardDetail` as
`externalIssue` (`ref`, the issue number, and `url`). It is `null` for a card
that was never synced, and for every card once the project is no longer
connected to GitHub.

## Working an asset in tabs

An asset is in one of three phases — `pre_dev`, `dev`, `production` — and its
work is broken into tabs, each built from blocks (`notes`, `checklist`, `files`,
`work`). A project keeps templates: sets of tabs a new asset starts from.

```
GET /api/q/assets.templates?projectId=<id>           # what the project keeps
-d '{"commandId":"<uuid>","projectId":"<id>","categoryId":"<id>","name":"Tank","templateId":"<id>"}'
  → /api/c/assets.createAsset                        # leave templateId out for the category's own
GET /api/q/assets.detail?assetId=<id>                # .tabs, each with its blocks
-d '{"commandId":"<uuid>","assetTabId":"<id>","done":true}'
  → /api/c/assets.updateTab
```

`assets.applyTemplate` adds a template's tabs to an asset that already exists,
after the ones it has. `assets.createTemplate` takes the tabs as a definition,
so a template can be written by hand as easily as saved from an asset. Hours
(`work.log`) and links to files (`assets.linkFile`) take an `assetTabId` to say
which tab they were for; they stay the asset's either way.

## Commenting on an asset

Feedback on art belongs on the asset, the way a remark about a card belongs on
the card. An asset's conversation comes back with the asset, oldest first:

```
GET /api/q/assets.detail?assetId=<id>                # .comments, and .canComment
-d '{"commandId":"<uuid>","assetId":"<id>","body":"The shoulder spikes read too busy from the back."}'
  → /api/c/assets.comment
```

The body is what `board.comment` takes, marks and all: `@[Name](user:<id>)`
tells somebody on the project, and `#[KEY](card:<id>)` or `#[KEY](asset:<id>)`
names a card or another asset. It needs its own permission, `asset.comment`,
which every group that allows commenting on a card was given when it arrived.
An archived project takes no comments.

## Whether a milestone is on pace

`projects.burndown` is the dashboard's burndown as numbers: the points left at
the end of every day of the running milestone, from its first day to today,
each beside `idealPoints` — where an even pace from the first day's total down
to nothing on the ship date would have it. More left than the pace is behind.

```bash
curl -s -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/q/projects.burndown?slug=saltmarsh" | jq '.data.milestone, .data.days[-1]'
```

`milestone` says which one it is. When none is running it is null, and the days
are the whole project's last thirty with `idealPoints` null, because there is no
date to keep pace with. It is null as well for an agent allowed the dashboard
(`dashboard.view`) and not the release plan (`milestone.view`), so check it
before reading the line as a milestone's. Only cards with points count: a card
nobody has sized is left out rather than read as nothing.

## Finding anything else

Every screen in the app is these two endpoints, so an agent can do anything a
person with the same permissions can. The names follow the area:
`board.moveCard`, `board.comment`, `work.log`, `projects.addMember`,
`assets.createAsset`.

**These are names, not shapes.** Nothing on this page says what body any of them
takes, and guessing one from the nearest example is how `board.moveCard` gets
sent `listId`. The authority is the schema:
`app/Shared/src/<area>/commands/`, where every command is a `defineCommand` with
its Zod object beside it. Read the one you want before sending it.

`docs/Flows.md` draws what happens when one is called, and why a refusal is a
refusal. Which permission a command needs is what its refusal names; the whole
list is `app/Server/src/domain/authorization/permission-rules.ts`.
`docs/Agents.md` is for whoever set the agent up, and covers the Cloudflare
settings above from the other side.

---

## Rules for an assistant working a real board

- **Read before writing.** Ask `board.view` and say what you found before
  changing anything.
- **Say the plan first.** "Twelve cards, four groupings, here they are" — and
  wait. Sorting is easy to do and slow to undo.
- **A fresh `commandId` per action.** Reusing one silently does nothing.
- **One card at a time.** If the tenth fails, the first nine stand, and the board
  says exactly where it got to.
- **Leave existing legends alone** unless asked. Somebody made them on purpose.
- **A refusal is not a puzzle.** `403` means ask for the permission; do not look
  for another route to the same change.
- **Everything is on the record.** Every action is in the audit trail under the
  agent's own name, which is the point of it having one.
