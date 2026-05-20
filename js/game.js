// Game owns the canvas, the entities and the top-level state machine.
// FEAT-001 implements READY -> PLAYING -> WIN. FEAT-002 will hang
// DYING / GAME_OVER / PAUSED off the same switch in tick().

import { Maze } from './maze.js';
import { Pacman } from './pacman.js';
import { Input } from './input.js';

const POINTS = { pellet: 10, power: 50 };
const MAX_DT = 0.05; // clamp big frame gaps so a tab-resume doesn't teleport pac-man

/**
 * @typedef {'READY'|'PLAYING'|'WIN'|'GAME_OVER'} GameState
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
    this.pacman = new Pacman(this.maze);

    this.score = 0;
    this.lives = 3;
    /** @type {GameState} */
    this.state = 'READY';
    this.time = 0;
    this._lastT = 0;
    this._running = false;

    this._setOverlay('READY!\nPress SPACE to play');
    this._updateHUD();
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
   * State-machine update. Each branch is intentionally small so FEAT-002
   * (ghosts, dying, pause, game over) can extend it without rewriting.
   * @param {number} dt seconds
   */
  update(dt) {
    this.time += dt;

    switch (this.state) {
      case 'READY':
        if (this.input.isActionPressed('start')) {
          this.state = 'PLAYING';
          this._setOverlay('');
        }
        break;

      case 'PLAYING':
        this.pacman.update(dt, this.input, (kind) => this._onPellet(kind));
        if (this.maze.remainingPellets() === 0) {
          this.state = 'WIN';
          this._setOverlay('YOU WIN!\nPress SPACE to play again');
        }
        break;

      case 'WIN':
      case 'GAME_OVER':
        if (this.input.isActionPressed('start')) this._restart();
        break;
    }

    this._updateHUD();
  }

  render() {
    const ctx = this.ctx;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.maze.draw(ctx, this.time);
    this.pacman.draw(ctx);
  }

  _onPellet(kind) {
    this.score += POINTS[kind] || 0;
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
    this.score = 0;
    this.lives = 3;
    this.state = 'READY';
    this._setOverlay('READY!\nPress SPACE to play');
  }
}
