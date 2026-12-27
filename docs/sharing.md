# Sharing

A set in the cloud can have one link: whoever has it sees all cards and their rules, without an account. Or it is shared
[with people](#with-people), who have to log in. Nobody but the owner can change anything. What else sharing may become is in [accounts-and-sharing.md](accounts-and-sharing.md#sharing).

## For the user

- The Share window has **Link** as its first choice. Its blue button does the next step: log in, keep the set in the cloud, keep its pictures there, make the link, copy it. **End link** ends it at once.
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
- The person finds the set in the menu of sets → *Manage sets and folders*, under **Shared with you**, and can take it out of that list; sharing it again doesn't bring it back. It opens the same page as a link, in a new tab.
- Each person has a link of their own, `/share#p<id>`. It works only for them: the page asks for the login, with Google too, and others are told that it isn't theirs.
- What viewers may do (the two ticks) is one choice for the whole set, for the link and for everybody.
- **An email** tells the person, if they have a confirmed address and want such emails. It names the owner but not the set, so that nothing the sender wrote is in it. It has a link to stop these emails, without logging in; the account window has a tick.
  Addresses that no account has confirmed never get one. Somebody who gave their address before there were such emails (`users.notify` is empty) gets them only after ticking it.

## The page

`share.html`, served as `/share#<id>`. The part after `#` isn't sent when the page is requested, and the page sends it to the server in the header `x-share`, so it stays out of logs of addresses. Search engines are told to leave the page out.

- Portraits first, then landscapes: on a phone two portraits to a row and one landscape. An open card takes the whole width, with its rules below it; on a wide window they are beside it.
- **Linked cards**: below a card in the list stands what it is linked with, "Split pile with …", "Traveller line with …", "Heirloom: …", "Ally: …", and a line leads to the next card if that is one of them. An open card shows them as small
  pictures under its rules, to go to with a click. The words come from the cards' types and links (`relations` in `src/library/partners.ts`), as a link itself doesn't say what it is for.
- Swiping, buttons and the arrow keys go to the next card; the browser's back button and Esc close it. Pinching zooms, and then a swipe moves the picture.
- It draws the cards itself with the editor's code (`src/render/`), one at a time and only near what is in view. It loads none of the editor's own code, but the fonts (4.4 MB, then kept for a week), frames and symbols.
- Nothing on it reports a set (decided). The owner of the site can turn all links off on `/admin`, or suspend an account.

## The server

| | |
|---|---|
| `GET`, `POST`, `DELETE sets/:id/link` | For the owner: the link, making it or changing what viewers may do (`copy`, `export`), ending it. Without the set's pictures it answers 409, `pictures` |
| `POST sets/:id/allow` | What viewers may do, for the link and all people |
| `POST sets/:id/people`, `DELETE people/:id` | Shares with a user (`who`), and stops it |
| `GET shared/mine`, `DELETE shared/:id` | For the person: what is shared with them; takes a set out of their list |
| `GET shared?after=` | The set, its owner's username, what to offer (`copy`, `export`), and its cards, 100 at a time |
| `GET shared/pictures?picture=…&card=…` | Up to six pictures in one answer: a line of JSON with their sizes, then one after the other. Only pictures of this set |

- The table `shares` holds the id, 128 random bits. It isn't hidden in the database: the sets it leads to are in there too.
- The table `grants` has a row for each person: the account, or the address, and the id of their link. Every request with such a link looks at who is logged in.
- For each of the two tables, three triggers delete the link with its set, and when the set's pictures leave the cloud, so nothing else has to think of it. A suspended account's links don't work while it is suspended.
- The setting `shares`, a switch on `/admin`, turns all links off, and making new ones.

**Limits.** 50 people for a set, and 50 tries a day to add somebody, as each tells whether a username exists. 10 emails a day from one user, 5 to one, 25 in all (`LIMITS`).

Everybody's saving needs the same 100,000 requests a day, so pictures come by six and the browser keeps them for a week. Opening a set of 30 cards with art costs about 6 requests, and one written row. Each opening counts
as 1 and a fifth of the number of cards; at 20,000 a day (`SHARING`) the link rests until midnight UTC. That is some 2,800 openings for 30 cards, or 950 for 100. Each person's link has a limit of its own. It counts openings, so it doesn't stop somebody who sends requests by hand.

## Code

| File | |
|---|---|
| `server/shares.ts` | What the routes do, limits. The table is in `server/db.ts` |
| `src/share/load.ts` | Getting a shared set and its pictures |
| `src/share/draw.ts` | Drawing its cards |
| `src/share/copy.ts` | Copying it into the viewer's library |
| `src/share/save.ts`, `save.css` | Exporting and printing it, loaded when a button is pressed. The work is done by `src/app/images.ts` and `sides.ts`, as in the editor |
| `src/share/main.ts`, `style.css` | The page |
| `src/app/share.ts` | The Share window; `LinkSharing` is what it needs for the link |
| `src/app/ruleline.ts` | A line of rules, for the page and the Rules view |
