# The Keeper Remembers

**Play it in your browser:** https://whenommmm.github.io/keeper-remembers/

A penalty game against a goalkeeper that learns your habits, remembers them overnight and tells you what it knows. Stay unpredictable, bluff it, and fool it.

Made by **Vansh Srivastava** as Question 1 of the LILA Games game designer written test. Portfolio: https://whenom-interactive.vercel.app

## How to play

- **Hold** anywhere to power up and **release** to shoot. Move the mouse (or your thumb) to aim. On phones, the aim sits above your thumb.
- **Look left or right** before a shot (buttons, or Q and E). It's a tell, and you decide whether it's honest. The keeper learns your bluffs too.
- **Fool it:** score while it dives the wrong way on a confident read, and you get a bonus point.
- Rounds are 5 shots. After each round the keeper shows its notebook: what it has learned about you.
- **Keyboard:** arrow keys aim, hold Space to power up, release to shoot.
- **Peek at its mind** shows its prediction for your next shot as a heat map. **Wipe its memory** resets everything.

## The core loop

Aim, choose power (a placed shot is accurate but slow; a blast is fast but strays), maybe bluff with a look, shoot, then see where the keeper guessed and how sure it was. Every shot teaches it something, so every shot after that is a small mind game: keep doing what works, or break the habit before it catches on.

## The day-1 hook

The keeper's memory is saved in your browser and fades slowly between days. When you come back, it greets you with its notes on you ("When you look left, you go to the right 78% of the time") and dares you to prove it wrong. A day streak counts how many days in a row you've played.

## How the AI works

The keeper is a real learning opponent, running entirely in the browser. No server, no API key, no language model.

**What it watches.** Every shot is recorded with where you aimed (6 zones: left, centre or right, low or high) and the situation: your previous one and two shots, whether the last one went in, whether you're behind, level or ahead in the round, which shot of the round it is, and whether you glanced left or right first.

**How it predicts** (`js/brain.js`). A team of six simple "experts" each keeps a running count of where you shoot in one kind of situation: overall, after a given zone, after a given pair of zones, after a goal or save, under pressure, by shot number, and after a look. Each predicts the next shot. Experts that predict well gain trust and the others lose it (the Hedge algorithm for combining experts, with a small share of trust always kept back so the keeper can adapt when you change). The prediction is the trust-weighted mix. Counts fade with every shot and between days, so recent habits count most.

**How it decides** (`js/keeper.js`). Like a real keeper, it either dives early on a guess or waits and reacts. Diving early to the right zone saves about 73% of shots, and the wrong zone none. Reacting saves almost everything down the middle but only 9-14% in the corners. It weighs those against how likely its read is right (its confidence, tempered by how often it has really been right lately) and dives early only when that beats reacting. So it never dives early for the middle, and an unpredictable shooter only ever faces a keeper that reacts.

**How it explains itself.** A habit only goes in the notebook if it passes a statistical test (at least 5 shots, and well beyond what chance would produce), so the keeper doesn't invent habits. Before it has proven anything, it shows plain counts, clearly marked as early notes.

## Proof that it's fair and that it learns

`tests/sim.mjs` plays thousands of penalties with simulated shooters, against the learning keeper and against a keeper that only reacts:

| Shooter | Keeper reads the shot right | Dives early | Saves (reacting keeper) | Saves (learning keeper) |
|---|---|---|---|---|
| Unpredictable | 20% (about chance) | 2% | 28% | 29% |
| Has habits | 53% | 81% | 25% | 39% |
| Bluffs (looks left, shoots right) | 42% | 84% | 19% | 31% |

When a shooter switches habits halfway, the keeper's reads drop to 10%, recover to over 40% within 20 shots, and reach about 70% after that. `tests/habit-threshold.mjs` checks the notebook: in realistic short sessions it reports a made-up habit for a random shooter 7% of the time, and catches real habits 79-99% of the time. `tests/tune.mjs` and `tests/measure.mjs` are how the keeper's speed, reach and reaction time were chosen.

```bash
node --test tests/     # 5 automated checks: fair, learns, reads bluffs, adapts, honest notebook
node tests/sim.mjs     # the full table above
```

## Run it locally

ES modules need a web server (not `file://`):

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

## Project layout

```
index.html          the page
js/rules.js         goal geometry, shot physics and save rules (pure functions)
js/brain.js         the learning model and the notebook's habit sentences
js/keeper.js        when the keeper dives early or reacts
js/lines.js         what the keeper says, tagged by moment
js/main.js          drawing, input, screens, sound and saving
tests/              simulations and automated checks
```

## How AI was used

I worked with Claude (Anthropic's AI) throughout. We brainstormed several concepts and I chose this one. I asked for the keeper to be a real learning opponent rather than a scripted one, and for small touches that set it apart from usual penalty games, and chose the ones that went in: the Look and bluffing, the read reveal, the "fooled it" bonus and the notebook. Claude wrote most of the code and the simulations, and the keeper was tuned with the simulations above. The keeper's lines were drafted with AI.
