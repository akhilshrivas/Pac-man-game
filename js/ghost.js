// Ghost entity. Movement is tile-aligned: at each tile centre the ghost
// looks at the four neighbours (excluding the reverse direction) and
// picks the non-wall option that minimises Manhattan distance to a
// per-mode target tile. FRIGHTENED ghosts pick a random non-reverse
// neighbour. EATEN ghosts target the ghost-house door at double speed
// and switch back to the active global mode on arrival.

// Centering tolerance for tile-aligned turn decisions. Scales with speed
// so a fast ghost (notably EATEN at 180 px/s = 3 px/frame at 60Hz) still
// gets at least one sample inside each tile satisfying `centered`. With
// stride s the worst-case sample lands s/2 from any tile centre, so the
// tolerance must be >= s/2 + epsilon to never miss a tile.
const TURN_TOLERANCE = 1.2;
const TOLERANCE_EPSILON = 0.1;

/** Per-frame centering tolerance for a ghost moving at `speed` px/sec. */
function tolerance(speed) {
  // 60Hz -> stride = speed / 60 -> half-stride = speed / 120.
  return Math.max(TURN_TOLERANCE, speed / 120 + TOLERANCE_EPSILON);
}

// Classic-style direction preference order used to break distance ties.
const DIR_ORDER = [
  { x: 0, y: -1 }, // up
  { x: -1, y: 0 }, // left
  { x: 0, y: 1 },  // down
  { x: 1, y: 0 }   // right
];

/**
 * @typedef {'SCATTER'|'CHASE'|'FRIGHTENED'|'EATEN'} GhostMode
 */

export class Ghost {
  /**
   * @param {import('./maze.js').Maze} maze
   * @param {{
   *   name: 'blinky'|'pinky'|'inky'|'clyde',
   *   color: string,
   *   spawn: { col: number, row: number },
   *   scatterTarget: { col: number, row: number },
   *   homeTile: { col: number, row: number },
   *   releaseDelay?: number
   * }} opts
   */
  constructor(maze, opts) {
    this.maze = maze;
    this.tileSize = maze.tileSize;
    this.name = opts.name;
    this.color = opts.color;
    this.spawn = opts.spawn;
    this.scatterTarget = opts.scatterTarget;
    this.homeTile = opts.homeTile;
    this.releaseDelay = opts.releaseDelay || 0;

    this.normalSpeed = 90;
    this.frightenedSpeed = 55;
    this.eatenSpeed = 180;
    this.speed = this.normalSpeed;

    /** @type {GhostMode} */
    this.mode = 'SCATTER';
    this.frightenedFlash = false;

    this.dir = { x: 0, y: -1 };
    this._lastTileKey = '';
    this._releaseTimer = this.releaseDelay;

    this.x = 0;
    this.y = 0;
    this.reset();
  }

  /** Place ghost back at its spawn point, facing up, in SCATTER mode. */
  reset() {
    const TS = this.tileSize;
    this.x = this.spawn.col * TS + TS / 2;
    this.y = this.spawn.row * TS + TS / 2;
    this.dir = { x: 0, y: -1 };
    this.mode = 'SCATTER';
    this.frightenedFlash = false;
    this._lastTileKey = '';
    this._releaseTimer = this.releaseDelay;
  }

  /**
   * Externally request a mode change. Direction is reversed when
   * entering (or re-entering) FRIGHTENED so a power pellet eaten while
   * a ghost is already frightened still flips its direction. EATEN
   * ghosts ignore non-EATEN external requests; they self-transition on
   * reaching the ghost-house door.
   * @param {GhostMode} newMode
   */
  setMode(newMode) {
    if (this.mode === 'EATEN' && newMode !== 'EATEN') return;
    if (newMode === 'FRIGHTENED') {
      // Reverse direction on every FRIGHTENED request - including when
      // already FRIGHTENED - to match the arcade.
      this.dir = { x: -this.dir.x, y: -this.dir.y };
      this.frightenedFlash = false;
      this.mode = 'FRIGHTENED';
      this._lastTileKey = '';
      return;
    }
    if (newMode === this.mode) return;
    this.mode = newMode;
    // Force a fresh decision at the next tile centre.
    this._lastTileKey = '';
  }

  /**
   * Advance one frame.
   * @param {number} dt
   * @param {import('./pacman.js').Pacman} pacman
   * @param {Ghost|null} blinky needed for inky's chase target
   * @param {'SCATTER'|'CHASE'} globalMode
   */
  update(dt, pacman, blinky, globalMode) {
    if (this._releaseTimer > 0) {
      this._releaseTimer -= dt;
      return;
    }

    // Pick a speed for the current mode.
    if (this.mode === 'EATEN') this.speed = this.eatenSpeed;
    else if (this.mode === 'FRIGHTENED') this.speed = this.frightenedSpeed;
    else this.speed = this.normalSpeed;

    const TS = this.tileSize;
    const col = Math.floor(this.x / TS);
    const row = Math.floor(this.y / TS);
    const cx = col * TS + TS / 2;
    const cy = row * TS + TS / 2;
    const tol = tolerance(this.speed);
    const centered =
      Math.abs(this.x - cx) <= tol &&
      Math.abs(this.y - cy) <= tol;

    const tileKey = `${col},${row}`;

    if (centered && tileKey !== this._lastTileKey) {
      this._lastTileKey = tileKey;

      // EATEN ghost arriving home -> respawn into the active global mode.
      if (this.mode === 'EATEN' && this._isAtHome(col, row)) {
        this.mode = globalMode;
        this.dir = { x: 0, y: -1 };
        this.frightenedFlash = false;
      }

      const target = this._chooseTarget(pacman, blinky, col, row);
      const newDir = this._chooseDir(col, row, target);
      if (newDir) {
        this.dir = newDir;
        this.x = cx;
        this.y = cy;
      } else if (this.dir.x !== 0 || this.dir.y !== 0) {
        // No legal forward move - reverse out of the dead-end.
        this.dir = { x: -this.dir.x, y: -this.dir.y };
      }
    }

    this.x += this.dir.x * this.speed * dt;
    this.y += this.dir.y * this.speed * dt;

    // Tunnel wrap on tunnel rows (matches Pac-Man).
    if (this.maze.isTunnelRow(row)) {
      const halfW = TS / 2;
      const worldW = this.maze.cols * TS;
      if (this.x < -halfW) this.x = worldW + halfW;
      else if (this.x > worldW + halfW) this.x = -halfW;
    }
  }

  /**
   * Per-mode target tile (Manhattan-distance objective).
   * @returns {{col:number,row:number}|null} null signals random pick (FRIGHTENED).
   */
  _chooseTarget(pacman, blinky, myCol, myRow) {
    const TS = this.tileSize;
    const pacCol = Math.floor(pacman.x / TS);
    const pacRow = Math.floor(pacman.y / TS);

    if (this.mode === 'EATEN') {
      return this.homeTile;
    }
    if (this.mode === 'FRIGHTENED') {
      return null;
    }

    // While still inside the ghost house, head straight for the door
    // regardless of mode so the ghost actually exits before chasing.
    if (this._isInsideHouse(myCol, myRow)) {
      return this.homeTile;
    }

    if (this.mode === 'SCATTER') {
      return this.scatterTarget;
    }

    // CHASE - per-ghost personality.
    const pacDir = pacman.dir;
    switch (this.name) {
      case 'blinky':
        return { col: pacCol, row: pacRow };
      case 'pinky':
        return { col: pacCol + pacDir.x * 4, row: pacRow + pacDir.y * 4 };
      case 'inky': {
        // Classic inky: pivot two ahead of pacman, then mirror through blinky.
        const pivotCol = pacCol + pacDir.x * 2;
        const pivotRow = pacRow + pacDir.y * 2;
        if (blinky) {
          const bCol = Math.floor(blinky.x / TS);
          const bRow = Math.floor(blinky.y / TS);
          return {
            col: pivotCol + (pivotCol - bCol),
            row: pivotRow + (pivotRow - bRow)
          };
        }
        return { col: pivotCol, row: pivotRow };
      }
      case 'clyde': {
        const d = Math.abs(myCol - pacCol) + Math.abs(myRow - pacRow);
        return d > 8 ? { col: pacCol, row: pacRow } : this.scatterTarget;
      }
      default:
        return this.scatterTarget;
    }
  }

  /**
   * Pick the next direction at the current tile. Excludes the reverse
   * of the current direction. Returns null if no legal non-reverse
   * neighbour is available.
   * @param {number} col
   * @param {number} row
   * @param {{col:number,row:number}|null} target
   */
  _chooseDir(col, row, target) {
    const reverse = { x: -this.dir.x, y: -this.dir.y };
    const candidates = [];
    for (const d of DIR_ORDER) {
      if (d.x === reverse.x && d.y === reverse.y && (d.x !== 0 || d.y !== 0)) continue;
      const nc = col + d.x;
      const nr = row + d.y;
      if (this._canEnter(nc, nr, row)) candidates.push(d);
    }
    if (candidates.length === 0) return null;

    if (target === null) {
      const idx = Math.floor(Math.random() * candidates.length);
      return candidates[idx];
    }

    let best = candidates[0];
    let bestDist = Infinity;
    for (const d of candidates) {
      const nc = col + d.x;
      const nr = row + d.y;
      const dx = nc - target.col;
      const dy = nr - target.row;
      const dist = dx * dx + dy * dy; // Euclidean^2 picks the same min as Manhattan in the grid graph but breaks ties more naturally
      if (dist < bestDist) {
        bestDist = dist;
        best = d;
      }
    }
    return best;
  }

  /**
   * Ghost-walkability rule. Walls block all ghosts. The ghost-house door
   * is only walkable when EATEN (returning home) or when the ghost is
   * currently inside the house (i.e., below the door row) so it can
   * leave at game start.
   */
  _canEnter(col, row, fromRow) {
    const t = this.maze.tileAt(col, row);
    if (t === '#') return false;
    if (t === '-') {
      if (this.mode === 'EATEN') return true;
      const door = this.maze.ghostHouseDoor[0];
      if (door && fromRow > door.row) return true;
      return false;
    }
    return true;
  }

  /** True if (col, row) is one of the ghost-house door tiles. */
  _isAtHome(col, row) {
    for (const d of this.maze.ghostHouseDoor) {
      if (d.col === col && d.row === row) return true;
    }
    return false;
  }

  /** True if (col, row) is inside the ghost-house interior (below the door). */
  _isInsideHouse(col, row) {
    const door = this.maze.ghostHouseDoor[0];
    if (!door) return false;
    if (row <= door.row) return false;
    // Approximate the house cols by 3 either side of the door.
    return col >= door.col - 3 && col <= door.col + 4;
  }

  /**
   * Render the ghost at its current position.
   * @param {CanvasRenderingContext2D} ctx
   */
  draw(ctx) {
    const TS = this.tileSize;
    const r = TS * 0.46;
    const x = this.x;
    const y = this.y;

    if (this.mode === 'EATEN') {
      this._drawEyes(ctx, x, y, r);
      return;
    }

    let bodyColor = this.color;
    if (this.mode === 'FRIGHTENED') {
      bodyColor = this.frightenedFlash ? '#ffffff' : '#1a2bff';
    }

    // Body: rounded top + scalloped skirt.
    ctx.fillStyle = bodyColor;
    ctx.beginPath();
    ctx.arc(x, y - 2, r, Math.PI, 0);
    ctx.lineTo(x + r, y + r * 0.85);
    const scallops = 3;
    const sw = (r * 2) / scallops;
    for (let i = 0; i < scallops; i++) {
      const px = x + r - i * sw;
      ctx.lineTo(px - sw / 2, y + r * 0.45);
      ctx.lineTo(px - sw, y + r * 0.85);
    }
    ctx.closePath();
    ctx.fill();

    if (this.mode === 'FRIGHTENED') {
      // Scared face: dot eyes + zig-zag mouth.
      const accent = bodyColor === '#ffffff' ? '#1a2bff' : '#ffe1a8';
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(x - r * 0.35, y - r * 0.1, r * 0.13, 0, Math.PI * 2);
      ctx.arc(x + r * 0.35, y - r * 0.1, r * 0.13, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      const my = y + r * 0.32;
      const mw = r * 0.7;
      ctx.moveTo(x - mw, my);
      ctx.lineTo(x - mw * 0.5, my - 3);
      ctx.lineTo(x, my);
      ctx.lineTo(x + mw * 0.5, my - 3);
      ctx.lineTo(x + mw, my);
      ctx.stroke();
    } else {
      this._drawEyes(ctx, x, y, r);
    }
  }

  /** White eyes with pupils oriented toward the current direction. */
  _drawEyes(ctx, x, y, r) {
    const eyeR = r * 0.3;
    const eyeOff = r * 0.34;
    const eyeY = y - r * 0.1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x - eyeOff, eyeY, eyeR, 0, Math.PI * 2);
    ctx.arc(x + eyeOff, eyeY, eyeR, 0, Math.PI * 2);
    ctx.fill();

    const pupR = eyeR * 0.55;
    const pdx = this.dir.x * eyeR * 0.4;
    const pdy = this.dir.y * eyeR * 0.4;
    ctx.fillStyle = '#1a2bff';
    ctx.beginPath();
    ctx.arc(x - eyeOff + pdx, eyeY + pdy, pupR, 0, Math.PI * 2);
    ctx.arc(x + eyeOff + pdx, eyeY + pdy, pupR, 0, Math.PI * 2);
    ctx.fill();
  }
}
