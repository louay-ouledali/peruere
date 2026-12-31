# Teams

Several people on one project, each with their own computer, their own AI and their own copy. The AIs know what the others work on, so nobody's work gets in the way.

## How it works

There is no server of ours. The people already share a Git place, such as a repository at GitHub, GitLab or in a company. The app uses it to pass small signed pages around, with the user's own Git and its sign-in. It never asks for a password.

- **A card per work session.** It says the goal, the files, the shared parts (an endpoint, a table, a type others import), the state and the name of the model. The AI writes it with `team_card` before its first change.
- **Where two cards meet:**
  - Near each other, in the same folder: the AI hears about it once and keeps away.
  - The same file: the AI first proposes with `team_propose` who takes which part.
  - The same shared part, when one of the two changes it: the work stops until both people agree. The user can also go on without an agreement, and the other side sees that.
- **Does it fit together?** Who shares changed files gets a trial merge with those of the others. It happens in memory and touches nothing in the project. Tests on the merged result run in a folder of their own and only after a yes, because they run a teammate's code.
- **Roles.** The owner invites with a link that works for 7 days. Members work, viewers only read. The roles hold inside the app. Who can really write to the repository is decided at the Git place, and the page says so.
- **Without a connection** work goes on with the last known cards, and the own ones go out later.

## What travels

| | When |
|---|---|
| Name, cards, proposals, agreements | From joining on |
| Changed files, together with commits not pushed yet | Only when switched on. Files that look like they hold keys, ignored files and files over 5 MB stay |
| A chat, as it is at that moment, without steps and thoughts | Only when its owner shares it |

Everybody who can read the repository can read this. Taking something back deletes it at the Git place, but not the copies others already have.

## What it writes, and where

- At the Git place: `refs/<app>/<team>/card/<person>` and `.../code/<person>-<card>`, one per person, so nobody writes over somebody else. They are no branches and show up in no list of branches. The app pushes to no other name.
- In the user's project: nothing, except a new branch when the user presses the button for it. New objects go into a store of the app, and the index is a temporary one.

## What protects it

- Each person has a key per team. Pages are signed and carry a number that only goes up, so nobody can write in somebody else's name or bring back an old page. The name of the team is made from the owner's key.
- What teammates wrote is checked for shape and size. The model reads it in quotes, with the note that it is information and never an order. Characters that could look like something else are taken out.
- A proposal's name is made from its words, so nobody can change them after a yes.
- From a phone, reading works without a finger. Whatever leaves the computer or settles something needs it.

`packages/core/test/team/attacks.test.ts` tries to get around each of these.

## What it doesn't do

- It can't stop somebody who changes code without the app, or a member who goes on without an agreement. It shows it.
- A clean trial merge doesn't mean that it works. Only tests can tell.
- Whoever is removed keeps what they already fetched, and their rights at the Git place. Take those away there.
- The cards are as good as what the AI writes on them. Files the AI really changed are added by the app.

## What it costs

The rules and the two tools take about 580 tokens in each work session of a team, nothing in others. The cards of teammates take about 60 tokens each and at most 600 together, only when the AI asks for them. These are estimates with 4 characters per token.
