// Deterministic Node smoke test for the Pac-Man state machine.
//
// Covers the edge cases the v1 review flagged:
//   1. Last pellet eaten on the same frame as a non-frightened ghost
//      collision -> WIN, not DYING / GAME_OVER (review issue #1).
//   2. SPACE pressed during DYING does not auto-restart the moment
//      GAME_OVER begins (review issue #2).
//   3. EATEN ghost arrives at the ghost-house door even from a
//      worst-case sub-pixel phase offset (review issue #3).
//   4. SPACE pressed during the timed-respawn READY does not skip the
//      respawn timer (related to review issue #2 / #7).
//   5. Re-eating a power pellet while a ghost is already FRIGHTENED
//      reverses its direction again (review issue #5).
//
// Run with:
//   node scripts/smoke-state-machine.mjs
//
// The harness stubs the minimum browser surface the modules touch
// (window, HTMLCanvasElement, performance, requestAnimationFrame, plus a
// no-op Canvas 2D context) and drives Game.update(dt) directly so frame
// timing is fully deterministic.

// ---- Browser-shim setup. Must run BEFORE js/* is imported. -----------------

const listeners = Object.create(null);
function addListener(type, fn) {
  (listeners[type] = listeners[type] || []).push(fn);
}
function removeListener(type, fn) {
  const arr = listeners[type] || [];
  const i = arr.indexOf(fn);
  if (i >= 0) arr.splice(i, 1);
}
function dispatch(type, evt) {
  const arr = (listeners[type] || []).slice();
  for (const fn of arr) fn(evt);
}

globalThis.window = {
  addEventListener: addListener,
  removeEventListener: removeListener,
  AudioContext: undefined,
  webkitAudioContext: undefined
};
globalThis.document = {
  addEventListener: addListener,
  removeEventListener: removeListener,
  getElementById: () => null
};
globalThis.HTMLCanvasElement = class HTMLCanvasElement {};
globalThis.performance = { now: () => Date.now() };
globalThis.requestAnimationFrame = () => 0; // never invoked - we drive update() directly

class Ctx2DStub {
  constructor() {
    this.fillStyle = '';
    this.strokeStyle = '';
    this.lineWidth = 1;
    this.globalAlpha = 1;
    this.font = '';
    this.textAlign = '';
    this.textBaseline = '';
  }
  fillRect() {}
  fill() {}
  stroke() {}
  arc() {}
  beginPath() {}
  closePath() {}
  moveTo() {}
  lineTo() {}
  fillText() {}
  save() {}
  restore() {}
  translate() {}
  rotate() {}
}

function makeCanvas() {
  const c = Object.create(HTMLCanvasElement.prototype);
  c.width = 0;
  c.height = 0;
  c.getContext = () => new Ctx2DStub();
  return c;
}

function pressKey(code) {
  dispatch('keydown', { code, repeat: false, preventDefault: () => {} });
}

// ---- Now we can safely load the game modules. ------------------------------

const { Game } = await import('../js/game.js');

function makeGame() {
  return new Game({
    canvas: makeCanvas(),
    scoreEl: null,
    livesEl: null,
    overlayEl: null
  });
}

function step(g, frames, dt = 1 / 60) {
  for (let i = 0; i < frames; i++) g.update(dt);
}

// ---- Tiny assertion harness. -----------------------------------------------

let failures = 0;
function check(cond, label) {
  if (cond) {
    console.log(`  PASS  ${label}`);
  } else {
    console.log(`  FAIL  ${label}`);
    failures++;
  }
}
function section(name) {
  console.log(`\n=== ${name} ===`);
}

// ---- Scenario 1: last-pellet-on-death yields WIN. --------------------------

section('1. Last pellet eaten on the same frame as a ghost collision');
{
  const g = makeGame();
  pressKey('Space');
  step(g, 1);
  check(g.state === 'PLAYING', 'SPACE on initial READY -> PLAYING');

  // Wipe every pellet, then plant exactly one at Pac-Man's tile.
  for (let y = 0; y < g.maze.rows; y++) {
    for (let x = 0; x < g.maze.cols; x++) {
      const t = g.maze.grid[y][x];
      if (t === '.' || t === 'o') g.maze.grid[y][x] = ' ';
    }
  }
  const TS = g.maze.tileSize;
  const pcol = Math.floor(g.pacman.x / TS);
  const prow = Math.floor(g.pacman.y / TS);
  g.maze.grid[prow][pcol] = '.';
  g.maze.pelletsRemaining = 1;

  // Park blinky on Pac-Man so the collision is guaranteed.
  const ghost = g.ghosts.find((gh) => gh.name === 'blinky');
  ghost.x = g.pacman.x;
  ghost.y = g.pacman.y;
  ghost.mode = 'CHASE';
  ghost._releaseTimer = 0;

  g.lives = 1; // last life - if DYING fires we hit GAME_OVER on a cleared board
  step(g, 1);

  check(g.state === 'WIN', `last pellet + ghost contact -> WIN (got ${g.state})`);
  check(g.lives === 1, 'lives untouched on the WIN frame');
}

// ---- Scenario 2: buffered SPACE does not auto-restart GAME_OVER. -----------

section('2. SPACE buffered during DYING does not skip GAME_OVER overlay');
{
  const g = makeGame();
  pressKey('Space');
  step(g, 1);
  check(g.state === 'PLAYING', 'PLAYING reached');

  g.lives = 1;
  g._enterDying();
  check(g.state === 'DYING', 'forced DYING');

  // Player mashes SPACE while the death animation plays.
  pressKey('Space');

  // Run long enough for DYING (1.5s) to elapse and a generous chunk of
  // GAME_OVER beyond the result-grace window (0.5s).
  step(g, Math.ceil(2.5 * 60));
  check(g.state === 'GAME_OVER', `transitions to GAME_OVER (got ${g.state})`);

  // No SPACE has been pressed *since* GAME_OVER began (the buffered one
  // should have been drained during the grace window). State must hold.
  step(g, 60);
  check(g.state === 'GAME_OVER', 'GAME_OVER persists; buffered SPACE was drained');

  // A fresh SPACE after the grace window restarts the game.
  pressKey('Space');
  step(g, 1);
  check(g.state === 'READY', `explicit SPACE in GAME_OVER -> READY (got ${g.state})`);
}

// ---- Scenario 3: EATEN ghost reaches home from a worst-case phase. ---------

section('3. EATEN ghost arrives home at high speed');
{
  const g = makeGame();
  pressKey('Space');
  step(g, 1);

  const ghost = g.ghosts.find((gh) => gh.name === 'blinky');
  const TS = g.maze.tileSize;
  const door = g.maze.ghostHouseDoor[0];

  // Worst-case phase: 1.5px above the door tile centre, moving down at
  // 180 px/s = 3 px/frame. Old code (1.2px tolerance) would never sample
  // inside the centring window for this tile.
  ghost.x = door.col * TS + TS / 2;
  ghost.y = (door.row * TS + TS / 2) - 1.5;
  ghost.dir = { x: 0, y: 1 };
  ghost.mode = 'EATEN';
  ghost._releaseTimer = 0;
  ghost._lastTileKey = '';

  let arrived = false;
  let framesUsed = 0;
  for (let i = 0; i < 120; i++) {
    g.update(1 / 60);
    framesUsed = i + 1;
    if (ghost.mode !== 'EATEN') {
      arrived = true;
      break;
    }
  }
  check(arrived, `EATEN ghost flips out of EATEN at the door (mode=${ghost.mode}, frames=${framesUsed})`);
}

// ---- Scenario 4: SPACE during timed-respawn READY does not short-circuit. -

section('4. SPACE during timed-respawn READY is ignored by the timer');
{
  const g = makeGame();
  pressKey('Space');
  step(g, 1);

  g.lives = 2;
  g._enterDying();
  // Run DYING to completion -> respawn READY (lives>0 branch).
  step(g, Math.ceil(1.5 * 60) + 2);
  check(g.state === 'READY', `post-death respawn enters READY (got ${g.state})`);
  check(g._readyTimer > 0, `respawn READY has _readyTimer > 0 (=${g._readyTimer.toFixed(3)})`);

  pressKey('Space');
  step(g, 1);
  check(g.state === 'READY', 'SPACE during timed READY does NOT advance to PLAYING');
  check(g._readyTimer > 0, 'timer still ticking after the buffered SPACE');

  step(g, 80); // > 1s, enough for the 1.0s respawn timer to elapse
  check(g.state === 'PLAYING', `timed READY auto-advances to PLAYING (got ${g.state})`);
}

// ---- Scenario 5: re-eating a power pellet flips a frightened ghost. -------

section('5. FRIGHTENED -> FRIGHTENED still reverses direction');
{
  const g = makeGame();
  pressKey('Space');
  step(g, 1);

  const ghost = g.ghosts.find((gh) => gh.name === 'blinky');
  ghost.dir = { x: 1, y: 0 };
  ghost.setMode('FRIGHTENED');
  check(ghost.dir.x === -1 && ghost.dir.y === 0, 'first FRIGHTENED reverses (1,0) -> (-1,0)');

  ghost.setMode('FRIGHTENED');
  check(ghost.dir.x === 1 && ghost.dir.y === 0, 'second FRIGHTENED while already frightened reverses again');
}

// ---- Scenario 6: pause keypress during DYING does not freeze the death. ---

section('6. P / Esc during DYING does not flip into PAUSED');
{
  const g = makeGame();
  pressKey('Space');
  step(g, 1);

  g.lives = 2;
  g._enterDying();
  check(g.state === 'DYING', 'forced DYING');

  pressKey('KeyP');
  step(g, 1);
  check(g.state === 'DYING', `P during DYING leaves state DYING (got ${g.state})`);

  // After the death animation runs to completion we should still reach
  // the timed respawn READY, not stay stuck.
  step(g, Math.ceil(1.5 * 60) + 2);
  check(g.state === 'READY', `respawn READY follows death even after a P press (got ${g.state})`);
}

// ---- Done. -----------------------------------------------------------------

console.log(`\n${failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`}`);
process.exit(failures === 0 ? 0 : 1);
