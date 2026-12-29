# Writing text for the app

For every label, tooltip, message, email and page that a user reads. The rules are distilled from texts that the user rewrote.

| Before | After | Why |
|---|---|---|
| Of the whole card. Automatic: by the types | Card background color (defaults to type colors) | Names the thing; the default is an aside |
| At the bottom of the text: the yellow banner that names a card's Heirloom, or the purple one… | Heirloom or Study banner above the card types | One noun phrase, no description of what can be seen |
| Keep the card as it is now under a name | Record a version of the current card that can be restored | Says what it does, in the usual words |
| Open another set, or make one | Choose set | Verb and object |
| How many of each card there are, and what is on the backs | Export the set in a printable format | The purpose, not the contents |
| Copy images of the set, to post them | Image copying, access control, and collaboration | Lists all functions, not one use |
| Distance between lines… Drag to change | *(without the last sentence)* | Doesn't explain the control itself |

## Rules

1. **Noun phrases for things and settings**: "Size of lines such as "+1 Card"". No "This is…", no "Whether…", no "How many of…".
2. **Verb and object for actions**: "Copy card image to clipboard", "Choose set", "Restore this version". Articles may go in labels, buttons and tooltips.
3. **What it does, not how it feels or why it is nice.** No imagery, no asides, no reassurance.
4. **Usual interface words**: version, restore, export, format, access, storage, default, custom. Not "bring back", "go on", "of your own", "by hand".
5. **Defaults, examples and shortcuts in brackets at the end**: "(defaults to type colors)", "(Ctrl+G)", "(portrait, landscape, etc.)".
6. **No half sentences joined by commas, colons or semicolons.** "Automatic: by the types" is "(defaults to card types)". Two facts are two sentences.
7. **No sentence starts with a dangling "It", "That" or "One"**, and no relative clause where an adjective does: "custom color", not "a color that you made".
8. **Lists of features** are verb and object or a noun phrase, without periods (`about.html`): "Store sets in the cloud with a free account".
9. **Full sentences only where something has to be explained**: errors, warnings, consequences, help and legal pages. Then short and direct: what happened, what to do.
10. Tooltips and labels have no period unless there are two sentences. Commas before the last "and" of three or more.
11. **Nothing gets lost that a user needs**: consequences ("can't be undone"), limits, and shortcuts stay.

The app is called Dominion Generator, without "the". The view names are Card, Rules, Gallery, Resources, Print and Cloud. The side panes are the left pane and the right pane.

After changing texts, look for others that name the same thing: labels are quoted in the help (`src/app/help.ts`) and here in `docs/`, and names of undo steps are
keys in `src/usage/names.ts`.
