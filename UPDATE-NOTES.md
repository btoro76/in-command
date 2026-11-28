# In Command update

Open with a local HTTP server, or copy these files into the existing GitHub Pages project. The map data is unchanged. No new server dependency is needed.

- Fixed four commanders and muted colors.
- New title screen and card artwork.
- Unlimited weighted cards, war chest, purchase/activation limits, and card effects.
- Installable PWA manifest and offline service worker.
- Compact player table and card collection.

Run automated checks: `node tests/cards.mjs`.

Old-format saves are kept under their original key but cannot be continued in the revised ruleset. The new game uses a separate save key.

Browser rendering and installation have not been tested on a physical Android device.
