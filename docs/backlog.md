# Backlog

What the user wants done and hasn't been started, in no order. An item goes when it is built; what it changed belongs on the page for that area.

## Agents that work on sets

Connecting an agent and reading sets is built ([agents.md](agents.md)). Decided by the user on 2026-12-27; what is left, in this order:

1. **Editing.** An agent can do everything the user can, from the text to the formatting, as one more editor in the set's [room](live.md): it is seen there, and waits where somebody types.
   - It can't add pictures, but can change the size and place of those that are there.
   - Before an agent first changes a card, a version of it is kept. The user can go back to it, and so can the agent. Cards it deletes go to *Recently deleted*.
   - Limits: 200 cards in a request, 600 new cards an hour and 2,000 a day, 100,000 changes a day.
   - **Seeing the card**: a tool that gives a picture of it. Planned with Cloudflare's Browser Run, which opens the app's own drawing on the server, so the picture is exactly the app's. Workers Paid includes 10 hours of it a month, then $0.09 an hour.
     Not tried yet.
2. **Knowledge.** Looking up real cards (`assets/cards.json`), checking cards, and a skill for designing Dominion cards. The skill has what matters most from the Fan Card Creation Guide, and its full text, taken from the wiki with permission. Nothing links to the wiki.
3. **Going live**, once the user has tried it with their own Claude.
