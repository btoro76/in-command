# Risk

**▶ Play: https://btoro76.github.io/risk/**

The classic game of global domination, in the browser. Plain HTML, CSS and JavaScript — no build step.

## Play

Play online at the link above, or run it locally through any static server (ES modules don't load from `file://`):

```bash
python3 -m http.server   # then open http://localhost:8000
```

It's hosted on GitHub Pages from the `master` branch. The game autosaves in the browser, so you can close the tab and continue later.

## Rules (classic)

- **Setup:** territories are dealt at random; starting armies are 35 / 30 / 25 / 20 for 3 / 4 / 5 / 6 players (40 each in a two-player game).
- **Reinforce:** one army per three territories (minimum 3), plus continent bonuses — Asia 7, North America 5, Europe 5, Africa 3, South America 2, Australia 2.
- **Cards:** take at least one territory in a turn to earn a card. Trade three of a kind, one of each, or any pair plus a wild for 4, 6, 8, 10, 12, 15, then +5 per set. +2 armies on a pictured territory you own. Five or more cards forces a trade. Eliminate a player and you take their cards.
- **Attack:** up to 3 attacking dice (one fewer than your armies) against up to 2 defending dice; highest pairs compared, defender wins ties. After a capture you must move in at least as many armies as dice rolled. *Blitz* rolls until the territory falls or you're down to one army.
- **Fortify:** one move per turn between territories connected through your own, leaving at least one behind.

Play against 1–5 computer opponents. Pan and pinch-zoom the map on a phone; scroll-zoom and drag on desktop.

## Code

| File | What it is |
| --- | --- |
| `js/map-data.js` | 42 territories, adjacency, continents and sea routes (geometry from the Wikimedia Commons [Risk board SVG](https://commons.wikimedia.org/wiki/File:Risk_board.svg), CC BY-SA) |
| `js/engine.js` | The rules, as pure state and functions — no DOM |
| `js/ai.js` | Computer players: continent-focused reinforcement, odds-based attacks, card trading, fortifying borders |
| `js/main.js` | Board rendering, pan/zoom, input, panels, save/load |
| `test/engine.test.mjs` | Rules tests plus full computer-only games |

```bash
npm test
```

Originally forked from [rzencoder/risk](https://github.com/rzencoder/risk).
