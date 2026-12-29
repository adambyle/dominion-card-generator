# Sharing

A set in the cloud can have one link: whoever has it sees all cards and their rules, without an account. Or it is shared
[with people](#with-people), who have to log in, and who can be let [edit it](#people-who-can-edit). The user's own [agents](agents.md) get a set in the same window, and can [make its link](agents.md#links-that-agents-make). What else sharing may become is in [accounts-and-sharing.md](accounts-and-sharing.md#sharing).

## For the user

- The Share window has **Link** as its first choice. Its blue button does the next step: log in, keep the set in the cloud, keep its pictures there, make the link, copy it. **Remove link** ends it at once.
- The link shows the set as it is in the cloud at that moment. It works until it is ended, and ends by itself when the set is deleted or taken out of the cloud. It doesn't come back when the set does. A new link is another address.
- **A link needs the set's pictures in the cloud.** For a set that is there without them, the blue button first keeps them there, then makes the link. Taking the pictures out of the cloud later ends the link, and the question about it says so.
- The link is only made once everything changed here is saved, so it never starts out showing an older set.
- Viewers see the owner's username. Card backs aren't shown.
- **Copying**: viewers get the button *Copy to my sets*, unless the owner unticks *Viewers can copy the set and change their copy* in the Share window. The copy is a set of their own in their browser, with new ids and all pictures, and needs
  no account. It doesn't follow later changes, and stays when the link ends. The page then leads to the editor, which opens it. On phones a line says to open the link on a computer instead.
- **Exporting and printing**: with *Viewers can export and print the cards*, which is off at first, viewers get *Export…* and *Print…*, with the editor's own windows. It doesn't need the other tick. They save pictures of the cards (PNG, SVG, PDF)
  and sheets to print, not files to edit: those are a copy. Also only on computers.
- The ticks only hide the buttons. Whoever can see the cards can also get at their data, and the server doesn't try to prevent it.

## With people

- The Share window has **People** beside *Link*. The owner types a username or an email address; the list below has *Copy link* and *Remove* for each person. Everything a link needs, this needs too, and it ends in the same ways. A set can have both.
- **By username**: the account has to exist, and the window says when it doesn't. **By email address**: it works for the account that has [confirmed](server.md#email) that address, now or later. The owner isn't told whether there is one.
- Each person *can view* or *can edit*, chosen when they are added or later in the list. What follows is about viewing.
- The person finds the set in the menu of sets → *Manage sets and folders*, under **Shared with you**, and can take it out of that list; sharing it again doesn't bring it back. It opens the same page as a link, in a new tab.
- Each person has a link of their own, `/share#p<id>`. It works only for them: the page asks for the login, with Google too, and others are told that it isn't theirs.
- What viewers may do (the two ticks) is one choice for the whole set, for the link and for everybody.
- **An email** tells the person, if they have a confirmed address and want such emails. It names the owner but not the set, so that nothing the sender wrote is in it. It has a link to stop these emails, without logging in; the account window has a tick.
  Addresses that no account has confirmed never get one. Somebody who gave their address before there were such emails (`users.notify` is empty) gets them only after ticking it.

## People who can edit

- The set is among their own sets, with *By* and the owner's name, and opens in the normal editor. Until this browser has it, it stands under *In the cloud, not in this browser*. The page of their link has **Edit this set**.
- They can change everything in the set: its cards, name, colors, icons and symbols. **Only the owner** shares it, deletes it, or says whether its pictures are in the cloud. All of it counts as the owner's storage, also pictures that others add. Folders are each person's own.
- What others change shows almost at once, and one person at a time types in a line: [live.md](live.md).
- **A card that others delete** goes to the owner's *Recently deleted*, with who deleted it. It gets there as the owner's browser last had it, so a browser that never had the card has nothing to bring back.
- **When it ends** (the owner removes the person or lets them only view, deletes the set, takes it or its pictures out of the cloud), the set leaves their browser with a message. If something wasn't saved yet, that stays as a set of their own, *(my copy)*. Before
  the owner takes a set or its pictures out of the cloud or deletes it, the question names who can't edit it any more.
- **Leave set** (Set menu) gives it up. The owner sees that the person is gone, and can add them again.
- While sharing is turned off on `/admin`, or the owner is suspended, nothing arrives and nothing leaves their browser either: it goes on afterwards.
- A set that was opened from the same file before has the same id. One that is only in the browser becomes a copy with new ids; for one in the user's own cloud, the app says to duplicate it and delete the original.

## The page

`share.html`. Search engines are told to leave it out. Its address:

| | |
|---|---|
| `/share/<id>` | The link of a set. The server (`sharePage` in `server/preview.ts`) puts the set's name, its number of cards and the owner's username into the page's `og:` lines, which chats show as a preview |
| `/share#p<id>` | The link of [one person](#with-people). The part after `#` isn't sent when the page is requested, so the id stays out of logs of addresses and the preview is the general one in `share.html`. It would show the name to whoever sees the link, who can't open it |
| `/share#<id>` | The link of a set as it was made until 2026-12-28. It works as before, with the general preview; the Share window gives the new address |

- **The id of a set's link is in addresses**, so it can get into logs and the histories of browsers. That is the price of the name in the preview. The page tells browsers not to pass its address on (`no-referrer`), and its requests carry the id in the header `x-share`.
- **Chats keep a preview** as long as they like: a new name, or the end of the link, may not show there.
- A link that has ended, is turned off, or belongs to a suspended account gives the general preview, and the page says what is wrong. So does any fault of the database.
- The dev server shows the page at `/share/<id>` too, but without the name. To see that, serve the built app ([agents.md](agents.md#trying-it)).

- The rules of the whole set, if it has any, are above the cards and can be folded away.
- Portraits and full art first, then landscapes and pile markers, then mats: on a phone two portraits to a row, and one of the others. An open card takes the whole width, with its rules below it; on a wide window they are beside it.
- **Linked cards**: below a card in the list stands what it is linked with, "Split pile with …", "Traveller line with …", "Heirloom: …", "Ally: …", "Randomizer: …", and a line leads to the next card if that is one of them. An open card shows them as small
  pictures under its rules, to go to with a click. The words come from the cards' types and links (`relations` in `src/library/partners.ts`), as a link itself doesn't say what it is for.
- Swiping, buttons and the arrow keys go to the next card; the browser's back button and Esc close it. Pinching zooms, and then a swipe moves the picture.
- It draws the cards itself with the editor's code (`src/render/`), one at a time and only near what is in view. It loads none of the editor's own code, but the fonts (4.4 MB, then kept for a week), frames and symbols.
- Nothing on it reports a set (decided). The owner of the site can turn all links off on `/admin`, or suspend an account.

## The server

| | |
|---|---|
| `GET`, `POST`, `DELETE sets/:id/link` | For the owner: the link, making it or changing what viewers may do (`copy`, `export`), ending it. Without the set's pictures it answers 409, `pictures` |
| `POST sets/:id/allow` | What viewers may do, for the link and all people |
| `POST sets/:id/people`, `POST` and `DELETE people/:id` | Shares with a user (`who`, `edit`), changes whether they may edit, and stops it |
| `GET shared/mine`, `DELETE shared/:id` | For the person: what is shared with them to look at; takes a set out of their list. For one they may edit, that ends it |
| `sets/:id`, `pictures…?set=` | Reading and saving, as for one's own sets ([server.md](server.md)), with the id of the grant (`p…`) for the set. `GET sets` lists these sets under `shared` |
| `GET shared?after=` | The set, its owner's username, what to offer (`copy`, `export`), and its cards, 100 at a time |
| `GET shared/pictures?picture=…&card=…` | Up to six pictures in one answer: a line of JSON with their sizes, then one after the other. Only pictures of this set |

- The table `shares` holds the id, 128 random bits. It isn't hidden in the database: the sets it leads to are in there too.
- The table `grants` has a row for each person: the account, or the address, the id of their link, and whether they may edit (`edit`). Every request with such a link looks at who is logged in.
- For each of the two tables, three triggers delete the link with its set, and when the set's pictures leave the cloud, so nothing else has to think of it. A suspended account's links don't work while it is suspended.
- The setting `shares`, a switch on `/admin`, turns all links off, and making new ones.

**Limits.** 50 people for a set, of whom 10 may edit, and 50 tries a day to add somebody, as each tells whether a username exists. 10 emails a day from one user, 5 to one, 25 in all (`LIMITS`).

Everybody's saving needs the same 100,000 requests a day, so pictures come by six and the browser keeps them for a week. Opening a set of 30 cards with art costs about 7 requests, one of them for the page with its name, which previews in chats cost too, and one written row. Each opening counts
as 1 and a fifth of the number of cards; at 20,000 a day (`SHARING`) the link rests until midnight UTC. That is some 2,800 openings for 30 cards, or 950 for 100. Each person's link has a limit of its own. It counts openings, so it doesn't stop somebody who sends requests by hand.

## Code

| File | |
|---|---|
| `server/sets.ts` | `placeOf`: whose set a request is about, and whether the user may edit it |
| `src/cloud/sync.ts` | Keeps the sets of others in step too: `via` is the grant, `by` the owner |
| `server/shares.ts` | What the routes do, limits. The table is in `server/db.ts` |
| `server/preview.ts`, `functions/share/[id].ts` | The set's name in the page, for previews |
| `src/share/address.ts` | The id of the link in the address |
| `src/share/load.ts` | Getting a shared set and its pictures |
| `src/share/draw.ts` | Drawing its cards |
| `src/share/copy.ts` | Copying it into the viewer's library |
| `src/share/save.ts`, `save.css` | Exporting and printing it, loaded when a button is pressed. The work is done by `src/app/images.ts` and `sides.ts`, as in the editor |
| `src/share/main.ts`, `style.css` | The page |
| `src/app/share.ts` | The Share window; `LinkSharing` is what it needs for the link |
| `src/app/ruleline.ts` | A line of rules, for the page and the Rules view |
