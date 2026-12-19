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
board; a linked card on any board closes onto that board's last list.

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

## Telling a Discord post a card is done

A card can be linked to the Discord forum posts it answers. When the card is
finished — it lands on its board's last list, by any route — each of those posts
gets one message through the project's webhook, saying so and listing what else
the post is still waiting on.

Linking and unlinking take the post's address, as Discord's **Copy Link** gives
it. A `ptb.` or `canary.` host, `discordapp.com` and a trailing message id are
all accepted, and stored as `https://discord.com/channels/<server>/<post>`:

```bash
curl -s -X POST -H "Authorization: Bearer $LPM_KEY" -H 'content-type: application/json' \
  -d '{"commandId":"<a fresh uuid>","cardId":"<the card>","url":"https://discord.com/channels/<server id>/<post id>"}' \
  "$LPM_URL/api/c/board.linkDiscordPost"

-d '{"commandId":"<uuid>","cardId":"<the card>","url":"<the same address>"}'  → /api/c/board.unlinkDiscordPost
```

Both are **`card.update`**, the permission for editing a card. Linking a post
twice, or unlinking one that is not linked, succeeds and changes nothing. An
address that is not a post is a 422 on `url`.

`board.cardDetail` names them in `discordPosts` (`url`, `guildId`, `threadId`,
`linkedAt`), and `postsToDiscord` says whether the project has a webhook to post
through. Without one, links are kept and nothing is posted.

The webhook is a project setting beside the repository, and the same permission,
**`scm.connect`**:

```bash
-d '{"commandId":"<uuid>","projectId":"<id>","webhookUrl":"https://discord.com/api/webhooks/<id>/<token>"}'
  → /api/c/discord.connect
-d '{"commandId":"<uuid>","projectId":"<id>"}'  → /api/c/discord.disconnect

curl -s -H "Authorization: Bearer $LPM_KEY" \
  "$LPM_URL/api/q/discord.connection?projectId=<id>" | jq '.data.connection'
# { name, channelId, guildId, connectedAt, lastPostedAt, waiting, lastFailure }
```

`discord.connect` asks Discord about the webhook before keeping it, so an
address Discord does not know is a 422 on `webhookUrl` and nothing is stored.
The address is kept encrypted and **nothing ever returns it** — not
`discord.connection`, not the audit log — so keep your own copy if you need one.
Reading the connection is `project.view`. `lastFailure` is the last message
Discord would not take, with the post it was for, until one goes through.

Do not post in the thread yourself to say a card is done: finishing the card is
what says it.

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
