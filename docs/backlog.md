# Backlog

What the user wants done and hasn't been started, in no order. An item goes when it is built; what it changed belongs on the page for that area.

## Agents that work on sets

Users let their agents (Claude and others) work on cloud sets, through [collaboration](accounts-and-sharing.md#collaboration-a-later-phase): an agent is one more editor of the set.

- **Access through MCP**: a server of its own for reading and changing sets and cards. (`/api/usage/mcp` only reads usage statistics.)
- **A skill for making Dominion cards**, which draws on two things to design good cards: what the editor can do, and downloaded knowledge about Dominion.
  - All existing Dominion cards, for reference.
  - The wiki's [Fan Card Creation Guide](https://wiki.dominionstrategy.com/index.php/Fan_Card_Creation_Guide), included in the skill.
- **Agents are rate limited** against abuse, so that one can't be told to make 2,000 cards with pictures, for example. The storage limits are a second barrier.

Open:

- The wish says "cloud sets owned by users without accounts". Today a set in the cloud always has an owner with an account. Either the agent needs no account of its own, or such sets have to become possible.
- Whether the guide's and the cards' texts may be in the public repository, or only in what is published.
