# Pac-Man

A browser-based Pac-Man clone written in vanilla HTML5 + CSS + JavaScript
(ES modules). No build step, no dependencies, no network access required:
all graphics are drawn with the Canvas 2D API and all sound effects are
synthesised in code via WebAudio.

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
| Pause / resume  | `P` or `Esc` |

The most recently pressed direction is queued: Pac-Man will turn at the
next tile center where the requested path is open, just like the arcade.

## Rules

- Eat every pellet on the board to win.
- Regular pellet: **+10** points.
- Power pellet (the four pulsating dots near the corners): **+50** points.
  Eating a power pellet also flips every live ghost into a blue
  **frightened** state for ~7 seconds, reverses their direction, and
  lets Pac-Man eat them for escalating bonus points: **200, 400, 800,
  1600** for the first, second, third and fourth ghost eaten in a single
  power phase. The multiplier resets when the frightened phase ends.
- A frightened ghost flashes white near the end of the frightened
  phase as a warning that it is about to revert. When Pac-Man eats a
  frightened ghost it becomes a pair of eyes that races back to the
  ghost-house and revives there.
- Touching an unfrightened (red / pink / cyan / orange) ghost costs one
  life. The level resets and a brief "READY!" overlay shows before play
  resumes. You start with **3 lives**; running out triggers
  **GAME OVER**.
- The four ghosts each have a personality: Blinky (red) chases Pac-Man
  directly, Pinky (pink) targets four tiles ahead, Inky (cyan) targets
  an offset of Blinky and Pac-Man, and Clyde (orange) chases when far
  and runs to his corner when close. They periodically switch between
  CHASE and SCATTER (corner-patrol) modes.
- The middle row is a tunnel: walking off the left edge wraps you to
  the right edge and vice versa. Ghosts can use the tunnel too.
- Walls block movement; you can only turn at intersections.

## Project structure

```
.
|-- index.html        # canvas + HUD + overlay, loads js/main.js as a module
|-- css/
|   `-- style.css     # page, HUD, overlay styling
|-- js/
|   |-- main.js       # entry point, instantiates Game on DOMContentLoaded
|   |-- game.js       # main loop + state machine (READY/PLAYING/DYING/PAUSED/GAME_OVER/WIN)
|   |-- maze.js       # tile grid, wall/pellet rendering, collision queries
|   |-- pacman.js     # player entity (movement, mouth animation)
|   |-- ghost.js      # ghost entity (mode AI, targeting, rendering)
|   |-- input.js      # keyboard -> desired-direction buffer + action presses
|   `-- audio.js      # WebAudio sound-effects module (lazy, no external assets)
|-- README.md
`-- .gitignore
```

The maze is 28 columns x 31 rows of 20-pixel tiles, giving a 560x620
canvas.

## Notes

- All graphics are drawn in code (Canvas 2D shapes and paths). All sound
  effects are short oscillator-based blips synthesised at runtime via
  the WebAudio API. There are no external images, fonts or audio
  assets, so the game runs fully **offline** with no network access.
- The font stack is `'Courier New', Menlo, Consolas, monospace` and only
  uses fonts already on your system.
- Sound effects play after the first user gesture (the SPACE press that
  starts the game). If WebAudio is unavailable in your environment the
  game continues to run silently with no errors.
