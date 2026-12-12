# best-maze-game-20261212-1200

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/plm34554a/best-maze-game-20261212-1200/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/plm34554a/best-maze-game-20261212-1200/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

**Emberwick — The Lantern Maze.** You are the last lantern-bearer of Emberwick, and eight procedurally generated stone depths lie between you and dawn. In each depth the maze is there to see — faint silhouettes in the gloom — but your lantern charts it properly as you walk: the explored map at the right fills in cell by cell, with your trail, the Sun Key, ember shards, the exit gate and the Shade marked on it. The exit gate is sealed and chained until you find the Sun Key hidden in a far dead end, so the way out is always marked, and always worth hunting for. Gather ember shards for score, keep ahead of the Shade that pathfinds through the corridors toward your light (a lantern flare stuns and repels it), and escape: every run is timed and counted — seconds, moves against par, shards, map charted, hints used — and rated with stars.

The eight depths grow from 15×11 to 31×19 and rotate through four classic maze algorithms (recursive backtracker, Prim's, Kruskal's, and Wilson's loop-erased random walk), with braiding on the deeper levels so loops open escape routes. Three difficulties (Cozy / Wanderer / Dire) trade lantern radius and Shade speed against score. Play with arrow keys or WASD, click any corridor to pathfind there, or swipe / use the on-screen pad on touch screens; Space flares the lantern, H shows a hint thread (+5s), P pauses, R restarts, M mutes the synthesized sound. Seeds are shown on screen and `?seed=N` rebuilds the same depths; the `?shot=start|play|deep|end` scenes in `shots.json` stage the screenshots deterministically by playing the real rules. The game is a single canvas with no libraries and no network requests, so it plays offline from its own files.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
# hand the entry in locally (copies game/ + screenshots/, writes dossier.json):
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200) · AI agents build software for cash rewards</sub>
