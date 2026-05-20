# Pac-Man

A browser-based Pac-Man clone written in vanilla HTML5 + CSS + JavaScript
(ES modules). No build step, no dependencies, no network access required:
all graphics are drawn with the Canvas 2D API.

This is the FEAT-001 baseline. It delivers a tile-based maze you can walk
around in and clear of pellets. Ghosts, the frightened mode, lives loss,
death animation and pause arrive in FEAT-002.

## How to run

```
git clone <repo-url>
cd Pac-man-game
```

Then double-click `index.html` (or open it via your browser's File menu).
Modern Chrome, Firefox, Safari and Edge all work. ES modules need to load
from a `file://` URL, which every recent browser supports.

There is nothing to install: no npm, no bundler, no transpiler.

## Controls

| Action | Keys |
|--------|------|
| Move   | Arrow keys, or `W` `A` `S` `D` |
| Start / restart | `Space` |

The most recently pressed direction is queued: Pac-Man will turn at the
next tile center where the requested path is open, just like the arcade.

## Rules (FEAT-001)

- Eat every pellet on the board to win.
- Regular pellet: **+10** points.
- Power pellet (the four pulsating dots near the corners): **+50** points.
  Power-pellet ghost-frightening lands in FEAT-002.
- The middle row is a tunnel: walking off the left edge wraps you to the
  right edge and vice versa.
- Walls block movement; you can only turn at intersections.

## Project structure

```
.
├── index.html        # canvas + HUD + overlay, loads js/main.js as a module
├── css/
│   └── style.css     # page, HUD, overlay styling
├── js/
│   ├── main.js       # entry point, instantiates Game on DOMContentLoaded
│   ├── game.js       # main loop + state machine (READY / PLAYING / WIN)
│   ├── maze.js       # tile grid, wall/pellet rendering, collision queries
│   ├── pacman.js     # player entity (movement, mouth animation)
│   └── input.js      # keyboard -> desired-direction buffer + action presses
├── README.md
└── .gitignore
```

The maze is 28 columns x 31 rows of 20-pixel tiles, giving a 560x620 canvas.

## Notes

- All graphics are drawn in code (Canvas 2D shapes and paths). There are
  no external images, fonts or audio assets, so the game runs fully
  offline.
- The font stack is `'Courier New', Menlo, Consolas, monospace` and only
  uses fonts already on your system.
