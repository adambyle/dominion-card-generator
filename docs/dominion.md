# Dominion

A deck-building card game by Donald X. Vaccarino (Rio Grande Games, 2008). Players start with a weak
deck and buy better cards from a shared supply; the most victory points at the end wins.

## Play in brief

- A turn has an **Action** phase (one Action to start), a **Buy** phase (play Treasures, one Buy to
  start) and **Clean-up** (discard everything, draw five). Night cards add a **Night** phase between
  Buy and Clean-up.
- "Vanilla" effects are the ones printed as short bold lines: **+1 Card**, **+2 Actions**,
  **+1 Buy**, **+$2**. They print in this order: Cards, Actions, Buys, coins, then mostly Coffers, Villagers
  and VP; Treasures start with their coins. Later sets add **+1 Coffers**, **+1 Villager**, **+1 Favor** and **+1 Sun**.
- The **Supply** holds the basic cards (Copper, Silver, Gold, Estate, Duchy, Province, Curse) and ten
  **Kingdom** piles. Cards outside it carry *(This is not in the Supply.)* in italics.

## Portrait types

A type line lists one or more types ("Action - Attack - Duration"). Only some carry a color; see
[colors.md](colors.md). The same facts for the app's tests are in `research/game.json` ([sources.md](sources.md)).

Types print in this order: Action, Treasure, Reserve, Victory, Night, Duration, Attack, Reaction, the others, Liaison. A few cards
differ (Clerk is Action - Reaction - Attack), but Action or Treasure always comes first when there is one.

| Type | What it is | From |
|---|---|---|
| Action, Treasure, Victory, Curse | The basic four | Base |
| Attack | Hurts other players | Base |
| Reaction | Can be used from hand when something happens | Base |
| Duration | Stays in play for later turns | Seaside |
| Prize, Reward | Non-Supply cards won through Tournament (Prizes, first edition) or Joust (Rewards, second) | Cornucopia |
| Looter, Ruins, Knight, Shelter | Ruins are junk Actions, Shelters replace starting Estates | Dark Ages |
| Reserve, Traveller | Reserve cards wait on the Tavern mat; Travellers are exchanged upward (Page → Champion) | Adventures |
| Castle, Gathering | Castles are a pile of different Victory cards; Gathering piles collect VP | Empires |
| Night, Heirloom, Fate, Doom, Spirit, Zombie | Heirlooms replace a starting Copper; Fate uses Boons, Doom uses Hexes | Nocturne |
| Liaison; Augur, Clash, Fort, Odyssey, Townsfolk, Wizard | Liaisons give Favors; the others are split piles of four cards | Allies |
| Loot | Special Treasures | Plunder |
| Omen, Shadow | Omens bring on the Prophecy; Shadows have their own backs | Rising Sun |
| Learning | Names a Study on its purple banner; its Book symbol gets a player that Study | Arcana |
| Command | Plays other cards without moving them; can't play another Command | Added by the 2019 errata |

## Landscape types

Sideways cards that are not part of anyone's deck. Each type has its own color.

| Type | What it is | From |
|---|---|---|
| Event | Bought in the Buy phase for a one-time effect; has a cost | Adventures and later |
| Landmark | Changes scoring | Empires |
| Boon, Hex, State | Drawn or received through Fate and Doom cards | Nocturne |
| Project, Artifact | Projects are bought once and last; Artifacts pass between players | Renaissance |
| Way | An alternative use for any Action | Menagerie |
| Ally | What Favors are spent on | Allies |
| Trait | Modifies one Kingdom pile | Plunder |
| Prophecy | Takes effect when the Sun tokens run out | Rising Sun |
| Study | A lasting ability that goes with a Learning card; no cost | Arcana |

In a game: at most two of Events, Landmarks, Projects, Ways and Traits together are advised. The others come with cards: a Liaison brings one Ally, an Omen
one Prophecy, a Learning card its Study, Fate the Boons and Doom the Hexes. Only Events and Projects have a cost.

## Symbols

| Symbol | Meaning | Where it appears |
|---|---|---|
| Coin | Money, in costs and text | Everywhere |
| Potion | A second currency | Alchemy |
| Debt (copper hexagon, white number) | Cost paid later | Empires, Rising Sun |
| VP shield | Victory points | Everywhere |
| Sun | Sun tokens on a Prophecy | Rising Sun |
| Book | On Learning cards, for their Study | Arcana |

Costs can combine: coin + debt (Fortune), coin + Potion (Alchemist), debt alone (Engineer), Potion
alone (Vineyard). `*` means there is more to the cost than the number: the card isn't in the Supply, or its text changes what it costs or when it can be bought (Grand Market, Peddler), `+` that you may overpay.

The Potion, the Sun and the Book each belong to one set, and the app says so wherever it offers them. Debt doesn't: two sets have it.

## Pile sizes

| Cards | Copies |
|---|---|
| Kingdom pile; first of a Traveller line | 10 |
| Victory pile, except in a split pile | 12 (8 used by two players); also Port |
| Later Travellers, Champion and Teacher too | 5 each |
| Split piles | 5 + 5 of two cards, 4 of each of four |
| Heirloom, Shelter | 6 |
| Reward, Loot | 2 each |
| Prize, Knight, Zombie | 1 each |
| Castle | 8 different, 12 in all: two of Humble, Small, Opulent and King's Castle |
| Landscapes; State | 1; 6, one for each player (Lost in the Woods 1) |
| Curse; Ruins | 30; 50 of five kinds. 10 for each player after the first are used |
| Copper, Silver, Gold; Estate, other basic cards; Potion | 60, 40, 30; 24, 12; 16 |
| Not in the Supply | Horse 30, Spoils 15, Wish 12, Will-o'-Wisp 12, Imp 13, Ghost 6, Cart 40, Herb Garden and Witch's Tower 6 |
| Rats | 20 |

What isn't a Kingdom pile has no randomizer (the cards with blue backs that choose a game's Kingdom). A split pile has one for all its cards, which says how the pile is set up; it has the types and the cost of the top card, except that Castles
are only Victory - Castle.

## How cards are worded

- **+$2** gives coins; a big **$2** alone is a Treasure's value. **+1 VP** takes a token; a big VP shield is worth points at the end.
- A **dividing line** separates what happens on play from what happens at other times (when you gain it, in games using it, setup).
  "Now and at the start of your next turn" needs none, nor does a reminder in parentheses such as "(This is not in the Supply.)": it isn't an effect.
- Cards are **gained** (from the Supply, to the discard pile unless it says where), **bought** (never "purchased"), **trashed**, **discarded**,
  **set aside**, **revealed**, **exiled**, and from Travellers **exchanged**, which is no gain. Boons and Hexes are **received**.
- Other people are "each other player", in the singular "they".
- A cost has `*` when the card isn't in the Supply, and says so in its last line, in italics. It also has one when the text changes the card's own cost or says when it can be bought.
- An Heirloom's Kingdom card names it on a yellow **banner** at the bottom, a Learning card its Study on a purple one.

## What each set is about

| Set | Mechanics |
|---|---|
| Intrigue | Choices; Victory cards with other types |
| Seaside | Durations |
| Alchemy | Potion costs |
| Prosperity | Treasures, VP tokens, Platinum and Colony |
| Cornucopia & Guilds | Variety, Rewards; Coffers, Overpay |
| Hinterlands | Effects on gaining; Reactions |
| Dark Ages | Trashing, Ruins, Shelters, Spoils, Knights |
| Adventures | Events, Reserves, Travellers, tokens on piles |
| Empires | Debt, Landmarks, split piles, Gathering, VP tokens |
| Nocturne | Night, Heirlooms, Boons, Hexes, States, Spirits |
| Renaissance | Projects, Artifacts, Coffers, Villagers |
| Menagerie | Ways, Exile, Horses |
| Allies | Allies and Favors; split piles of four that rotate |
| Plunder | Loot, Traits, Durations that wait for something |
| Rising Sun | Prophecies and Omens (5, 8, 10, 12 or 13 Sun tokens for 2 to 6 players), Shadows, Debt |
| Arcana | Studies and Learning, Carts, Projects again |

Arcana has 37 Kingdom piles, 8 Studies and 23 Projects; its previews ended in December 2026 with 17, 4 and 11 of them, all in
`research/previews.json` with the cards they bring.

## Sets and editions

| Set | Released | Second edition |
|---|---|---|
| Dominion (base set) | 2008 | 2016 |
| Intrigue | 2009 | 2016 |
| Seaside | 2009 | 2022 |
| Alchemy | 2010 | |
| Prosperity | 2010 | 2022 |
| Cornucopia; Guilds | 2011; 2013 | 2024, as one box |
| Hinterlands | 2011 | 2022 |
| Dark Ages | 2012 | |
| Adventures | 2015 | |
| Empires | 2016 | |
| Nocturne | 2017 | |
| Renaissance | 2018 | |
| Menagerie | 2020 | |
| Allies | 2022 | |
| Plunder | 2022 | |
| Rising Sun | 2024 | |
| Arcana | expected early 2027; the previewed cards say 2026 | |
| Promos | various | |

A second edition drops some cards and adds others. Card *formatting* also changed around 2016, and
older sets were reprinted in the new style, so "second edition" here means the current look (see
[sources.md](sources.md)). Dates come from the randomizer's data, which gives every promo a
placeholder date.
