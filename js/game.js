// Game owns the canvas, the entities and the top-level state machine.
// States: READY, PLAYING, DYING, PAUSED, GAME_OVER, WIN. The READY state
// double-duties as both the initial pre-game prompt (waits for SPACE)
// and the brief 'READY!' overlay shown when respawning after a death
// (auto-advances on a timer).

import { Maze } from './maze.js';
import { Pacman } from './pacman.js';
import { Ghost } from './ghost.js';
import { Input } from './input.js';
import { SoundFX } from './audio.js';

const POINTS = { pellet: 10, power: 50 };
// Successive ghosts eaten during one frightened phase score 200, 400,
// 800, 1600. Reset when frightened ends.
const GHOST_POINTS_SEQ = [200, 400, 800, 1600];

const MAX_DT = 0.05;

const SCATTER_DURATION = 7;
const CHASE_DURATION = 20;
const FRIGHTENED_DURATION = 7;
const FRIGHTENED_FLASH_LEAD = 2.0; // last N seconds of frightened flash white

const READY_RESPAWN_DURATION = 1.0;
const DEATH_DURATION = 1.5;
const POPUP_LIFE = 1.0;
// Brief grace after entering GAME_OVER / WIN. Any 'start' press buffered
// during DYING is drained during this window so the player actually sees
// the result overlay before the restart can fire.
const RESULT_GRACE_DURATION = 0.5;

/**
 * @typedef {'READY'|'PLAYING'|'DYING'|'PAUSED'|'GAME_OVER'|'WIN'} GameState
 */

export class Game {
  /**
   * @param {{
   *   canvas: HTMLCanvasElement,
   *   scoreEl: HTMLElement|null,
   *   livesEl: HTMLElement|null,
   *   overlayEl: HTMLElement|null
   * }} opts
   */
  constructor(opts) {
    this.canvas = opts.canvas;
    this.ctx = this.canvas.getContext('2d');
    this.scoreEl = opts.scoreEl || null;
    this.livesEl = opts.livesEl || null;
    this.overlayEl = opts.overlayEl || null;

    this.maze = new Maze();
    this.canvas.width = this.maze.cols * this.maze.tileSize;
    this.canvas.height = this.maze.rows * this.maze.tileSize;

    this.input = new Input();
    this.audio = new SoundFX();
    this.pacman = new Pacman(this.maze);

    this.ghosts = this._buildGhosts();

    this.score = 0;
    this.lives = 3;
    /** @type {GameState} */
    this.state = 'READY';
    this.time = 0;
    this._lastT = 0;
    this._running = false;

    // Mode and timers.
    /** @type {'SCATTER'|'CHASE'} */
    this._globalMode = 'SCATTER';
    this._modeTimer = SCATTER_DURATION;
    this._frightenedTimer = 0;
    this._frightenedMultiplierIdx = 0;

    // Death + respawn.
    this._dyingT = 0;
    this._readyTimer = 0;
    this._resultTimer = 0;

    /** @type {{x:number,y:number,text:string,t:number,life:number}[]} */
    this._popups = [];

    this._setOverlay('READY!\nPress SPACE to play');
    this._updateHUD();
  }

  _buildGhosts() {
    const door = this.maze.ghostHouseDoor[0] || { col: 13, row: 12 };
    const spawns = this.maze.ghostSpawns;
    const cfg = [
      {
        name: 'blinky', color: '#ff3838',
        scatterTarget: { col: this.maze.cols - 2, row: 1 },
        releaseDelay: 0
      },
      {
        name: 'pinky', color: '#ffb8de',
        scatterTarget: { col: 1, row: 1 },
        releaseDelay: 1
      },
      {
        name: 'inky', color: '#33e1ff',
        scatterTarget: { col: this.maze.cols - 2, row: this.maze.rows - 2 },
        releaseDelay: 3
      },
      {
        name: 'clyde', color: '#ffb347',
        scatterTarget: { col: 1, row: this.maze.rows - 2 },
        releaseDelay: 5
      }
    ];
    const ghosts = [];
    for (let i = 0; i < cfg.length; i++) {
      const sp = spawns[i] || spawns[spawns.length - 1] || { col: door.col, row: door.row + 1 };
      ghosts.push(new Ghost(this.maze, {
        name: cfg[i].name,
        color: cfg[i].color,
        spawn: { col: sp.col, row: sp.row },
        scatterTarget: cfg[i].scatterTarget,
        homeTile: { col: door.col, row: door.row },
        releaseDelay: cfg[i].releaseDelay
      }));
    }
    return ghosts;
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastT = performance.now();
    const loop = (now) => {
      let dt = (now - this._lastT) / 1000;
      if (dt > MAX_DT) dt = MAX_DT;
      if (dt < 0) dt = 0;
      this._lastT = now;
      this.update(dt);
      this.render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /**
   * Top-level state-machine dispatch.
   * @param {number} dt seconds
   */
  update(dt) {
    this.time += dt;

    // Pause toggle is handled outside the switch so PAUSED can return.
    if (this.input.isActionPressed('pause')) {
      if (this.state === 'PLAYING') {
        this.state = 'PAUSED';
        this._setOverlay('PAUSED\nPress P to resume');
      } else if (this.state === 'PAUSED') {
        this.state = 'PLAYING';
        this._setOverlay('');
      }
    }

    switch (this.state) {
      case 'READY':
        if (this._readyTimer > 0) {
          this._readyTimer -= dt;
          if (this._readyTimer <= 0) {
            this._readyTimer = 0;
            this.state = 'PLAYING';
            this._setOverlay('');
          }
        } else if (this.input.isActionPressed('start')) {
          this.audio.init();
          this.audio.play('start');
          this.state = 'PLAYING';
          this._setOverlay('');
        }
        break;

      case 'PLAYING':
        this._updatePlaying(dt);
        break;

      case 'DYING':
        this._updateDying(dt);
        break;

      case 'PAUSED':
        // Frozen - only the pause toggle above can resume us.
        break;

      case 'WIN':
      case 'GAME_OVER':
        if (this._resultTimer > 0) {
          this._resultTimer -= dt;
          if (this._resultTimer < 0) this._resultTimer = 0;
          // Drain any 'start' press buffered during DYING so it cannot
          // auto-consume into an immediate restart on this state.
          this.input.isActionPressed('start');
        } else if (this.input.isActionPressed('start')) {
          this.audio.init();
          this.audio.play('start');
          this._restart();
        }
        break;
    }

    this._updatePopups(dt);
    this._updateHUD();
  }

  /** Per-frame update for the active PLAYING state. */
  _updatePlaying(dt) {
    // Mode timers.
    if (this._frightenedTimer > 0) {
      this._frightenedTimer -= dt;
      const flash = this._frightenedTimer < FRIGHTENED_FLASH_LEAD;
      for (const g of this.ghosts) {
        if (g.mode === 'FRIGHTENED') {
          g.frightenedFlash = flash && (Math.floor(this._frightenedTimer * 6) % 2 === 0);
        }
      }
      if (this._frightenedTimer <= 0) {
        this._frightenedTimer = 0;
        this._frightenedMultiplierIdx = 0;
        for (const g of this.ghosts) {
          g.frightenedFlash = false;
          if (g.mode === 'FRIGHTENED') g.setMode(this._globalMode);
        }
      }
    } else {
      this._modeTimer -= dt;
      if (this._modeTimer <= 0) {
        this._globalMode = this._globalMode === 'SCATTER' ? 'CHASE' : 'SCATTER';
        this._modeTimer = this._globalMode === 'SCATTER' ? SCATTER_DURATION : CHASE_DURATION;
        for (const g of this.ghosts) {
          if (g.mode === 'SCATTER' || g.mode === 'CHASE') g.setMode(this._globalMode);
        }
      }
    }

    // Pac-Man.
    this.pacman.update(dt, this.input, (kind) => this._onPellet(kind));

    // Ghosts.
    const blinky = this.ghosts.find((g) => g.name === 'blinky') || null;
    for (const g of this.ghosts) {
      g.update(dt, this.pacman, blinky, this._globalMode);
    }

    // Pac-Man vs ghost collision.
    // If Pac-Man cleared the last pellet on this frame the board is
    // already won, so a non-frightened collision must NOT trigger DYING
    // (otherwise eating the last pellet on the same frame as touching a
    // ghost loses a life - or hits GAME_OVER on a cleared board if it
    // was the last life). Frightened ghosts can still be eaten so the
    // player keeps the bonus points.
    const boardCleared = this.maze.remainingPellets() === 0;
    for (const g of this.ghosts) {
      if (!this._collides(this.pacman, g)) continue;
      if (g.mode === 'FRIGHTENED') {
        this._eatGhost(g);
      } else if (g.mode !== 'EATEN' && !boardCleared) {
        this._enterDying();
        return;
      }
    }

    // Win condition.
    if (this.maze.remainingPellets() === 0) {
      this._enterWin();
    }
  }

  _enterWin() {
    this.state = 'WIN';
    this._resultTimer = RESULT_GRACE_DURATION;
    this._setOverlay('YOU WIN!\nPress SPACE to play again');
  }

  _enterDying() {
    this.state = 'DYING';
    this._dyingT = 0;
    // Drain any buffered 'start' so a SPACE pressed during DYING does
    // not auto-consume into the restart branch on the next state.
    this.input.isActionPressed('start');
    this.audio.play('death');
  }

  _updateDying(dt) {
    this._dyingT += dt;
    if (this._dyingT < DEATH_DURATION) return;

    this.lives -= 1;
    if (this.lives <= 0) {
      this.state = 'GAME_OVER';
      this._resultTimer = RESULT_GRACE_DURATION;
      this._setOverlay('GAME OVER\nPress SPACE to restart');
      return;
    }
    // Reset positions and replay the brief READY screen.
    this.pacman.reset();
    for (const g of this.ghosts) g.reset();
    this._frightenedTimer = 0;
    this._frightenedMultiplierIdx = 0;
    this._globalMode = 'SCATTER';
    this._modeTimer = SCATTER_DURATION;
    this.state = 'READY';
    this._readyTimer = READY_RESPAWN_DURATION;
    this._setOverlay('READY!');
  }

  /**
   * Pellet eaten by Pac-Man.
   * @param {'pellet'|'power'} kind
   */
  _onPellet(kind) {
    if (kind === 'pellet') {
      this.score += POINTS.pellet;
      this.audio.play('chomp');
      return;
    }
    if (kind === 'power') {
      this.score += POINTS.power;
      this.audio.play('power');
      this._frightenedTimer = FRIGHTENED_DURATION;
      this._frightenedMultiplierIdx = 0;
      for (const g of this.ghosts) {
        if (g.mode !== 'EATEN') g.setMode('FRIGHTENED');
      }
    }
  }

  /** @param {Ghost} g */
  _eatGhost(g) {
    const idx = Math.min(this._frightenedMultiplierIdx, GHOST_POINTS_SEQ.length - 1);
    const pts = GHOST_POINTS_SEQ[idx];
    this.score += pts;
    this._frightenedMultiplierIdx += 1;
    this._popups.push({ x: g.x, y: g.y, text: `+${pts}`, t: 0, life: POPUP_LIFE });
    g.setMode('EATEN');
    this.audio.play('eatGhost');
  }

  /**
   * Pac-Man / ghost overlap test (circle vs circle, half-tile radius).
   * @param {Pacman} pac
   * @param {Ghost} ghost
   */
  _collides(pac, ghost) {
    const dx = pac.x - ghost.x;
    const dy = pac.y - ghost.y;
    const r = this.maze.tileSize * 0.55;
    return dx * dx + dy * dy < r * r;
  }

  render() {
    const ctx = this.ctx;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.maze.draw(ctx, this.time);

    // During DYING the ghosts vanish and Pac-Man plays a closing-arc
    // animation; otherwise everything renders normally.
    if (this.state === 'DYING') {
      this._drawDeathAnimation();
    } else {
      this.pacman.draw(ctx);
      for (const g of this.ghosts) g.draw(ctx);
    }

    this._drawPopups();
  }

  _drawDeathAnimation() {
    const ctx = this.ctx;
    const TS = this.maze.tileSize;
    const r = TS * 0.46;
    const progress = Math.min(this._dyingT / DEATH_DURATION, 1);
    // Mouth angle ramps from a small opening to a full closed circle.
    const openness = 0.05 + progress * (Math.PI - 0.05);
    if (openness >= Math.PI - 0.01) return;

    ctx.save();
    ctx.translate(this.pacman.x, this.pacman.y);
    ctx.rotate(this.pacman._facing || 0);
    ctx.fillStyle = '#ffd84d';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, openness, Math.PI * 2 - openness);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _updatePopups(dt) {
    if (this._popups.length === 0) return;
    for (const p of this._popups) p.t += dt;
    this._popups = this._popups.filter((p) => p.t < p.life);
  }

  _drawPopups() {
    if (this._popups.length === 0) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 14px "Courier New", monospace';
    for (const p of this._popups) {
      const a = Math.max(0, 1 - p.t / p.life);
      ctx.globalAlpha = a;
      ctx.fillStyle = '#33e1ff';
      ctx.fillText(p.text, p.x, p.y - p.t * 28);
    }
    ctx.restore();
  }

  _setOverlay(text) {
    const el = this.overlayEl;
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      el.textContent = '';
    } else {
      el.classList.remove('hidden');
      el.textContent = text;
    }
  }

  _updateHUD() {
    if (this.scoreEl) this.scoreEl.textContent = `Score: ${this.score}`;
    if (this.livesEl) this.livesEl.textContent = `Lives: ${this.lives}`;
  }

  _restart() {
    this.maze.resetPellets();
    this.pacman.reset();
    for (const g of this.ghosts) g.reset();
    this.score = 0;
    this.lives = 3;
    this._globalMode = 'SCATTER';
    this._modeTimer = SCATTER_DURATION;
    this._frightenedTimer = 0;
    this._frightenedMultiplierIdx = 0;
    this._popups = [];
    this._dyingT = 0;
    this._readyTimer = 0;
    this._resultTimer = 0;
    this.state = 'READY';
    this._setOverlay('READY!\nPress SPACE to play');
  }
}
