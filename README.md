# In Command

**▶ Play: https://btoro76.github.io/in-command/**

Territory strategy with a war chest and strategic cards, in the browser. Plain HTML, CSS and JavaScript — no build step.

## Play

Play online at the link above, or run it locally through any static server (ES modules don't load from `file://`):

```bash
python3 -m http.server   # then open http://localhost:8000
```

It's hosted on GitHub Pages from the `master` branch. The game autosaves in the browser, so you can close the tab and continue later.

## Game modes

- **Classic:** randomly distributed starting territories.
- **Empires:** four fixed connected regional empires, 10–11 territories each. The human player is Washington (blue), starting in the Americas; computer opponents are Xerxes (red) in Africa and the Middle East, Napoleon (green) in Europe, and Genghis Khan (ochre) in Asia and Australia. Classic mode retains Napoleon as the human player. Greenland belongs to Europe, Alaska to Asia & Australia, and Brazil to the Americas. Western Europe (including Spain) belongs to Xerxes. Some other border territories are reassigned for balance. Each player starts with 30 divisions and $100; normal placement and continent bonuses apply.

## Rules

Four fixed commanders. Each starts with $100. Capturing a territory earns $5.
Earn one Recruitment or Mobilization card per turn in which you conquer at least one territory. Buy one random strategic card per turn for $10 (Recruitment cannot be purchased). Activate one card per turn in Classic or two in Empires for free, except Recruitment at $10 per division. Intelligence automatically blocks card theft at no cost. No escalating exchanges or passive income.

The original board and connections are unchanged. Reinforce, attack and fortify phases remain. Install from the browser for immersive fullscreen and offline play.

## Code

| File | What it is |
| --- | --- |
| `js/map-data.js` | 42 territories, adjacency, continents and sea routes (geometry from the Wikimedia Commons [Risk board SVG](https://commons.wikimedia.org/wiki/File:Risk_board.svg), CC BY-SA) |
| `js/engine.js` | The rules, as pure state and functions — no DOM |
| `js/ai.js` | Computer players: continent-focused reinforcement, territory selection, strategic cards, fortifying borders |
| `js/main.js` | Board rendering, pan/zoom, input, panels, save/load |
| `test/engine.test.mjs` | Rules tests plus full computer-only games |

```bash
npm test
```

Originally forked from [rzencoder/risk](https://github.com/rzencoder/risk). 

## Card categories

Common (24% each): Intelligence, Mobilization. Uncommon (12% each): Fortifications, Offensive Surge, Espionage. Rare (4% each): Naval Expedition, Imperial Treasury, Continental Army, Relentless Advance. Recruitment is earned only. Empires commanders have four uses of their signature rare ability, included in the displayed card count and subject to the two-card-per-turn limit. Signature uses cannot be stolen or transferred. Fortifications are limited to one placement per player per game and four extra defensive divisions. Offensive Surge adds four temporary divisions. Espionage reveals a hand and steals one chosen card. Diplomacy and Treaty are removed.

Naval Expedition: choose an owned coastal territory and enemy coastal destination, allocate spare permanent divisions and receive five temporary divisions. Surviving temporary divisions advance on capture and expire before Fortify. Empires starts use adjusted connected regions.

Naval expedition survivors can continue attacking after landing. If no spare permanent division is available in connected friendly territory, one surviving naval division becomes a permanent occupation division on conquest. Other temporary divisions expire when attacks end.
