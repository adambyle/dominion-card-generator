# Sharing by link

A set in the cloud can have one link. Whoever has it sees all cards and their rules, without an account, and can't change
anything. What else sharing may become is in [accounts-and-sharing.md](accounts-and-sharing.md#sharing).

## For the user

- The Share window has **Link** as its first choice. Its blue button does the next step: log in, keep the set in the cloud, make the link, copy it. **End link** ends it at once.
- The link shows the set as it is in the cloud at that moment. It works until it is ended, and ends by itself when the set is deleted or taken out of the cloud. It doesn't come back when the set does. A new link is another address.
- A set that is in the cloud without its pictures is shown without art, own symbols and own icons. The Share window says so and offers to put them there.
- Viewers see the owner's username. Card backs aren't shown.
- **Copying**: viewers get the button *Copy to my sets*, unless the owner unticks *Viewers can copy the set and change their copy* in the Share window. The copy is a set of their own in their browser, with new ids and all pictures, and needs
  no account. It doesn't follow later changes, and stays when the link ends. The page then leads to the editor, which opens it. On phones a line says to open the link on a computer instead.
- The tick only hides the button. Whoever can see the cards can also get at their data, and the server doesn't try to prevent it.

## The page

`share.html`, served as `/share#<id>`. The part after `#` isn't sent when the page is requested, and the page sends it to the server in the header `x-share`, so it stays out of logs of addresses. Search engines are told to leave the page out.

- Portraits first, then landscapes: on a phone two portraits to a row and one landscape. An open card takes the whole width, with its rules below it; on a wide window they are beside it.
- Swiping, buttons and the arrow keys go to the next card; the browser's back button and Esc close it. Pinching zooms, and then a swipe moves the picture.
- It draws the cards itself with the editor's code (`src/render/`), one at a time and only near what is in view. It loads none of the editor's own code, but the fonts (4.4 MB, then kept for a week), frames and symbols.
- Nothing on it reports a set (decided). The owner of the site can turn all links off on `/admin`, or suspend an account.

## The server

| | |
|---|---|
| `GET`, `POST`, `DELETE sets/:id/link` | For the owner: the link, making it or changing whether it can be copied (`copy`), ending it |
| `GET shared?after=` | The set, its owner's username, whether to offer a copy, and its cards, 100 at a time |
| `GET shared/pictures?picture=…&card=…` | Up to six pictures in one answer: a line of JSON with their sizes, then one after the other. Only pictures of this set |

- The table `shares` holds the id, 128 random bits. It isn't hidden in the database: the sets it leads to are in there too.
- Two triggers delete the link with its set, so nothing that deletes sets has to think of it. A suspended account's links don't work while it is suspended.
- The setting `shares`, a switch on `/admin`, turns all links off, and making new ones.

**Limits.** Everybody's saving needs the same 100,000 requests a day, so pictures come by six and the browser keeps them for a week. Opening a set of 30 cards with art costs about 6 requests, and one written row. Each opening counts
as 1 and a fifth of the number of cards; at 20,000 a day (`SHARING`) the link rests until midnight UTC. That is some 2,800 openings for 30 cards, or 950 for 100. It counts openings, so it doesn't stop somebody who sends requests by hand.

## Code

| File | |
|---|---|
| `server/shares.ts` | What the routes do, limits. The table is in `server/db.ts` |
| `src/share/load.ts` | Getting a shared set and its pictures |
| `src/share/draw.ts` | Drawing its cards |
| `src/share/copy.ts` | Copying it into the viewer's library |
| `src/share/main.ts`, `style.css` | The page |
| `src/app/share.ts` | The Share window; `LinkSharing` is what it needs for the link |
| `src/app/ruleline.ts` | A line of rules, for the page and the Rules view |
