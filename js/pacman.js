// Pac-Man player entity. Position is stored in float pixels; movement is
// tile-aligned (turns only happen when centered on a tile and the
// neighboring tile in the desired direction is open).

const TURN_TOLERANCE = 1.2; // pixels from tile center that still count as "centered"

export class Pacman {
  /**
   * @param {import('./maze.js').Maze} maze
   */
  constructor(maze) {
    this.maze = maze;
    this.tileSize = maze.tileSize;
    this.speed = 110; // pixels per second
    this.dir = { x: 0, y: 0 };
    this.mouthPhase = 0;
    this._facing = 0; // last non-zero direction angle (so a stopped pacman keeps facing somewhere)
    this.reset();
  }

  /** Place pacman back at the maze spawn, stopped. */
  reset() {
    const sp = this.maze.pacmanSpawn;
    const TS = this.tileSize;
    this.x = sp.col * TS + TS / 2;
    this.y = sp.row * TS + TS / 2;
    this.dir = { x: 0, y: 0 };
    this._facing = 0;
  }

  /**
   * Advance one frame.
   * @param {number} dt seconds since last frame
   * @param {import('./input.js').Input} input
   * @param {(kind: 'pellet'|'power') => void} onPellet
   */
  update(dt, input, onPellet) {
    const TS = this.tileSize;
    const desired = input.desiredDir;

    const col = Math.floor(this.x / TS);
    const row = Math.floor(this.y / TS);
    const cx = col * TS + TS / 2;
    const cy = row * TS + TS / 2;
    const centered = Math.abs(this.x - cx) <= TURN_TOLERANCE && Math.abs(this.y - cy) <= TURN_TOLERANCE;

    if (centered) {
      // Allow instant reverse at any time (classic feel).
      if (desired.x === -this.dir.x && desired.y === -this.dir.y && (desired.x !== 0 || desired.y !== 0)) {
        this.dir = { x: desired.x, y: desired.y };
      } else if (desired.x !== 0 || desired.y !== 0) {
        const nc = col + desired.x;
        const nr = row + desired.y;
        if (!this.maze.isWall(nc, nr)) {
          this.dir = { x: desired.x, y: desired.y };
          this.x = cx;
          this.y = cy;
        }
      }
      // If the next tile in current direction is a wall, stop on the center.
      if (this.dir.x !== 0 || this.dir.y !== 0) {
        const nc = col + this.dir.x;
        const nr = row + this.dir.y;
        if (this.maze.isWall(nc, nr)) {
          this.dir = { x: 0, y: 0 };
          this.x = cx;
          this.y = cy;
        }
      }
    }

    // Move along current direction.
    this.x += this.dir.x * this.speed * dt;
    this.y += this.dir.y * this.speed * dt;

    // Tunnel wrap: only on rows the maze marked as tunnel rows.
    if (this.maze.isTunnelRow(row)) {
      const halfW = TS / 2;
      const worldW = this.maze.cols * TS;
      if (this.x < -halfW) this.x = worldW + halfW;
      else if (this.x > worldW + halfW) this.x = -halfW;
    }

    // Eat any pellet currently under pac-man's center.
    const newCol = Math.floor(this.x / TS);
    const newRow = Math.floor(this.y / TS);
    const ate = this.maze.eatPelletAt(newCol, newRow);
    if (ate && onPellet) onPellet(ate);

    // Animate mouth + remember last facing.
    if (this.dir.x !== 0 || this.dir.y !== 0) {
      this.mouthPhase += dt * 10;
      this._facing = this._angleFor(this.dir);
    }
  }

  _angleFor(d) {
    if (d.x === 1) return 0;
    if (d.x === -1) return Math.PI;
    if (d.y === -1) return -Math.PI / 2;
    if (d.y === 1) return Math.PI / 2;
    return this._facing;
  }

  /** @param {CanvasRenderingContext2D} ctx */
  draw(ctx) {
    const TS = this.tileSize;
    const r = TS * 0.46;
    const moving = this.dir.x !== 0 || this.dir.y !== 0;
    const openness = moving ? (Math.sin(this.mouthPhase) * 0.5 + 0.5) * 0.55 + 0.05 : 0.18;

    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this._facing);
    ctx.fillStyle = '#ffd84d';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, openness, Math.PI * 2 - openness);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
