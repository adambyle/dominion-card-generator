# Live editing

A set that somebody else may edit ([sharing.md](sharing.md#people-who-can-edit)) saves through the **live server**, always, also while its owner is alone in it. So does one that the owner's [agents](agents.md) have. All other sets save as described in
[server.md](server.md#syncing) and never use it. Live since 2026-12-27.

## For the user

- What others do shows after a fraction of a second, letter by letter. Nothing says that a set is live while one is alone in it.
- **Who is there**: while somebody else has the set open, the top bar says "Collaborating live" with their initials, each person in a color. A pointer on the initials tells the name and the card.
  The initials are also on the card each one is on, in the list and in *Gallery*. On the open card, others' carets and selections show in their colors, and a part that isn't being typed in, such as the art, has an outline.
- **One person at a time types in a line or field**: the title, the types, the cost, each paragraph, and the rules of the whole set as one. Who types in one that is taken sees "*name* is typing here." and nothing changes. It is free again 4 seconds (`HOLD`) after the last letter.
- When two begin in the same line at the same moment, the first to arrive has it, and the other's letters are taken back. Rules of the set that were written without a connection wait until nobody types in them, and new lines of both sides stay (`mergeRules`).
- **Without a connection** editing goes on. Afterwards everything changed is sent. What was typed in a line that somebody else is typing in just then becomes a version of the card.
- Undo takes back only one's own changes ([editor.md](editor.md)).

| At the same time | Result |
|---|---|
| Different cards, or different properties of one card | Both stay |
| The same property | What reaches the server last, for everyone |
| One edits a card, another deletes it | It is deleted, and is in the owner's *Recently deleted* with the last change that arrived |
| One edits a card, another moves it to another set | It is moved, with the changes that arrived. One that hadn't been sent yet becomes a version of the card in the browser where it was typed |
| Two move a card to different places | It is in one of these sets, or in two of them as two cards; never in none |
| Two reorder cards | Each move is one operation ("after card 7"), applied in order |
| Access ends | The room closes that connection. The set leaves that person's browser; unsent changes stay as *(my copy)* |
| The owner's storage is full | Changes go on; new cards and pictures are refused, with the reason |

## The room

One Durable Object for each set (`server/room.ts`), to which every browser that has the set open is connected by WebSocket (`GET sets/:id/live`). It decides the order of all changes.

1. A browser sends what differs from the server's state as operations (`SetOp` in `src/cloud/ops.ts`), one message at a time.
2. The room checks them, gives them the set's next number and writes them to **its own storage**; then it tells everyone, the sender too. That is the confirmation.
3. Three seconds after a change (`FLUSH`) an alarm brings what is new to the database, in the same form as normal saving. If the database fails, it tries again.
4. 30 seconds after the last browser has left, the room empties its storage. The next time it begins from the database.

So a change is always in a lasting place: the browser that made it, the room, or the database. The room may be stopped at any moment, and goes on from its storage. Sleeping connections cost nothing (WebSocket Hibernation).

- The numbers are those of the database (`seq`), so a set goes from normal saving to live and back without anything special.
- While others may edit a set, normal saving is refused (409, `live`). What still gets past the room, such as deleting the set or taking its pictures out, first has the room write everything, and then look again who may be there.
- A browser may ask for something that it wouldn't if it knew what has happened. So `gone` for a card that was moved, and `card` for one that is new to it, say which number it has `seen`. If the card has changed since, the room leaves it as it is.
  The browser hears of that change first, and then decides anew.
- If the order in the database lacks cards, the room adds them and gives that a new number, so that all browsers get the same order.
- The room looks again at who may edit whenever the server changes it (`tellRoom`, `checkRoomOf`).
- Limits: those of the cloud, and 200 messages from a browser in 10 seconds.
- [Agents](agents.md#editing) have no connection: the app's server hands their changes to the room (`change`), which checks and orders them as others. They are among those who are there for a minute (`AGENT_STAYS`) after a change.
- **Without the binding `ROOMS` there are no rooms**: such sets then save normally, and the open one asks for news every 4 seconds. Taking the binding away turns live editing off.

### Who is there

A browser says where its user is (`at`, a `Place`: card, part, caret), and the room sends everybody the whole list (`people`) whenever it changes. No change of the set is involved: it is kept only with the connections (their attachments, which outlast a sleeping room),
never stored, and gone when they close. The room gives the colors: the lowest number that is free, one for each user. More than 100 places from a browser in 10 seconds are dropped. When a computer loses its network without closing the connection, its user stays in the list until Cloudflare notices.

## The browser

`src/cloud/live.ts`. The library stays the place the app works with, and nothing keeps a list of what was done: the browser knows the server's state (`Base`), and **what differs from it was changed here**.

- What others did is made to that state, and what isn't confirmed is put on top again (`mergeCard`), so typing doesn't jump.
- After a lost connection it first gets everything after its number, and then sends only what still differs. So nothing is sent twice.
- Before cards are sent or taken away, that is noted (`Known.sending`), until the room answers. If the connection breaks in between, the browser recognizes its own doing in what it gets afterwards, and doesn't take it for somebody else's.
- Cards that move between sets, live or not, follow the rules for [moved cards](server.md#syncing).
- The server's state of changed cards is noted in the store `cloud` (`bases`, `set`), so closing the window without a connection loses nothing.
- **One tab is connected** (Web Lock `dcg.live.<set>`); the others follow through the library, and the connected one sends what they write.
  Tabs tell each other where the user is and who else is there (`BroadcastChannel` of the same name): the place of the window the user works in counts.
- A place is sent 150 ms after a move (`MOVED`), so that the caret arrives with the text. A caret beyond the end of the text is shown at the end.
- A connection that doesn't answer within 10 seconds counts as lost. It tries again after 1 to 30 seconds, and at once when the window or the network comes back. Meanwhile the save state says "Not saved to the cloud yet".
- Pictures go beside it, as for other sets: a card is there first, its picture follows.
- `Editor.outside` puts others' changes under the caret without moving it from its letters; they aren't steps of undo.

## Running it

The rooms are a Worker of their own, `dominion-generator-rooms` (`rooms/`), as Pages can't define Durable Objects. `npm run deploy` publishes it before the app. It has no address of its own; only the app reaches it, through the binding `ROOMS`
([setup.md](setup.md#g-live-editing)). For a moment old and new versions meet, so **each has to understand the other's messages**: add fields and operations, don't change them.

To try it here, run `npm run rooms` beside `npm run server` ("rooms" and "server" in `.claude/launch.json`); both use the database in `.wrangler/state`. Start the rooms first; if they are started again, start the server again too, or it may not find them. For two users, open the app under two names, such as
`ada.localhost` and `bob.localhost`, and give both to `ORIGINS`.

`src/cloud/live.test.ts` runs the real room, server and app code: two or three browsers, lost connections, stopped rooms, a failing database, nonsense messages, random changes after which everyone must have the same, and who is there. `livestress.test.ts` moves cards between live and ordinary sets at random, with two users on two computers each,
slow, broken and silent connections, closed windows, stopped rooms and a set that is live only at times. It checks the same as [`stress.test.ts`](server.md#working-on-it), and takes the same settings.

## Costs

The first 400,000 GB-s a month are included in Workers Paid, some 880 hours of rooms awake, and a million requests, where 20 incoming messages count as one. Somebody typing without a break sends up to 8 messages a second.
