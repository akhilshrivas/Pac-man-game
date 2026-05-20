// Tile-based maze for Pac-Man.
// Tile glyphs:
//   '#' wall            '.' pellet
//   'o' power pellet    ' ' empty / corridor
//   'P' pacman spawn    'G' ghost spawn
//   '-' ghost-house door (acts as wall for pacman)

const TILE_SIZE = 20;

// 28 columns x 31 rows. Every row is exactly 28 characters long; this is
// validated at construction. Power pellets sit in the four near-corners,
// the ghost house is in the center, row 13 is a tunnel row (open at both
// edges) which lets Pac-Man wrap around the screen.
const RAW_LAYOUT = [
  '############################', //  0
  '#............##............#', //  1
  '#.####.#####.##.#####.####.#', //  2
  '#o####.#####.##.#####.####o#', //  3
  '#.####.#####.##.#####.####.#', //  4
  '#..........................#', //  5
  '#.####.##.########.##.####.#', //  6
  '#.####.##.########.##.####.#', //  7
  '#......##....##....##......#', //  8
  '######.##### ## #####.######', //  9
  '######.##### ## #####.######', // 10
  '######.##          ##.######', // 11
  '######.## ###--### ##.######', // 12
  '      .   #G GG G#   .      ', // 13 <- tunnel row
  '######.## #      # ##.######', // 14
  '######.## ######## ##.######', // 15
  '######.##          ##.######', // 16
  '######.## ######## ##.######', // 17
  '######.##.########.##.######', // 18
  '######.##.########.##.######', // 19
  '#............##............#', // 20
  '#.####.#####.##.#####.####.#', // 21
  '#.####.#####.##.#####.####.#', // 22
  '#o..##.......P........##..o#', // 23
  '###.##.##.########.##.##.###', // 24
  '###.##.##.########.##.##.###', // 25
  '#......##....##....##......#', // 26
  '#.##########.##.##########.#', // 27
  '#.##########.##.##########.#', // 28
  '#..........................#', // 29
  '############################'  // 30
];

const COLS = 28;
const ROWS = RAW_LAYOUT.length;

/**
 * Tile-grid maze. Owns the layout, pellet bookkeeping, collision queries
 * and rendering of walls and pellets.
 */
export class Maze {
  constructor() {
    this.tileSize = TILE_SIZE;
    this.cols = COLS;
    this.rows = ROWS;

    // Working grid (mutated as pellets are eaten) + pristine copy for resets.
    this.grid = RAW_LAYOUT.map((row) => row.split(''));
    this._initialGrid = RAW_LAYOUT.map((row) => row.split(''));

    this._validate();
    this._extractMeta();
    this._countPellets();
  }

  /** Throws if the grid is malformed. */
  _validate() {
    if (this.grid.length !== ROWS) {
      throw new Error(`Maze: expected ${ROWS} rows, got ${this.grid.length}`);
    }
    let pacmanCount = 0;
    for (let y = 0; y < ROWS; y++) {
      const row = this.grid[y];
      if (row.length !== COLS) {
        throw new Error(`Maze: row ${y} has length ${row.length}, expected ${COLS}`);
      }
      for (let x = 0; x < COLS; x++) {
        if (row[x] === 'P') pacmanCount++;
      }
    }
    if (pacmanCount < 1) {
      throw new Error('Maze: layout has no Pac-Man spawn (P)');
    }
  }

  /** Pull spawn points and tunnel rows out of the grid. */
  _extractMeta() {
    this.pacmanSpawn = null;
    this.ghostSpawns = [];
    this.ghostHouseDoor = [];
    this.tunnelRows = [];

    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = this.grid[y][x];
        if (t === 'P') this.pacmanSpawn = { col: x, row: y };
        else if (t === 'G') this.ghostSpawns.push({ col: x, row: y });
        else if (t === '-') this.ghostHouseDoor.push({ col: x, row: y });
      }
    }
    for (let y = 0; y < ROWS; y++) {
      const left = this.grid[y][0];
      const right = this.grid[y][COLS - 1];
      if (left !== '#' && right !== '#') this.tunnelRows.push(y);
    }
  }

  _countPellets() {
    let n = 0;
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const t = this.grid[y][x];
        if (t === '.' || t === 'o') n++;
      }
    }
    this.pelletsRemaining = n;
  }

  /**
   * Read a tile. Out-of-bounds rows are walls; out-of-bounds columns on
   * tunnel rows are open space (so wrap-around works), other off-grid
   * columns are walls.
   * @param {number} col
   * @param {number} row
   * @returns {string}
   */
  tileAt(col, row) {
    if (row < 0 || row >= this.rows) return '#';
    if (col < 0 || col >= this.cols) {
      return this.isTunnelRow(row) ? ' ' : '#';
    }
    return this.grid[row][col];
  }

  /**
   * @param {number} col
   * @param {number} row
   */
  isWall(col, row) {
    const t = this.tileAt(col, row);
    return t === '#' || t === '-';
  }

  /** @param {number} row */
  isTunnelRow(row) {
    return this.tunnelRows.includes(row);
  }

  /**
   * Eat a pellet at the given tile. Returns 'pellet', 'power' or null.
   * @param {number} col
   * @param {number} row
   */
  eatPelletAt(col, row) {
    if (row < 0 || row >= this.rows || col < 0 || col >= this.cols) return null;
    const t = this.grid[row][col];
    if (t === '.') {
      this.grid[row][col] = ' ';
      this.pelletsRemaining--;
      return 'pellet';
    }
    if (t === 'o') {
      this.grid[row][col] = ' ';
      this.pelletsRemaining--;
      return 'power';
    }
    return null;
  }

  remainingPellets() {
    return this.pelletsRemaining;
  }

  /** Restore the original pellet layout (used on game restart). */
  resetPellets() {
    this.grid = this._initialGrid.map((row) => row.slice());
    this._countPellets();
  }

  /**
   * Render walls and pellets.
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} time elapsed seconds (for power-pellet pulse)
   */
  draw(ctx, time) {
    const TS = this.tileSize;

    // Walls: dark blue body, brighter blue glow on edges that face open space.
    const DARK = '#0a1f78';
    const GLOW = '#3a6cff';

    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (this.grid[y][x] !== '#') continue;
        ctx.fillStyle = DARK;
        ctx.fillRect(x * TS, y * TS, TS, TS);
      }
    }

    ctx.fillStyle = GLOW;
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        if (this.grid[y][x] !== '#') continue;
        const px = x * TS;
        const py = y * TS;
        if (!this._isHardWall(x, y - 1)) ctx.fillRect(px, py, TS, 2);
        if (!this._isHardWall(x, y + 1)) ctx.fillRect(px, py + TS - 2, TS, 2);
        if (!this._isHardWall(x - 1, y)) ctx.fillRect(px, py, 2, TS);
        if (!this._isHardWall(x + 1, y)) ctx.fillRect(px + TS - 2, py, 2, TS);
      }
    }

    // Ghost-house door: thin pink bar.
    ctx.fillStyle = '#ffb8de';
    for (const d of this.ghostHouseDoor) {
      ctx.fillRect(d.col * TS, d.row * TS + TS / 2 - 2, TS, 4);
    }

    // Pellets.
    const pulse = 4 + Math.sin(time * 6) * 1.5;
    for (let y = 0; y < this.rows; y++) {
      for (let x = 0; x < this.cols; x++) {
        const t = this.grid[y][x];
        const cx = x * TS + TS / 2;
        const cy = y * TS + TS / 2;
        if (t === '.') {
          ctx.fillStyle = '#ffe1a8';
          ctx.beginPath();
          ctx.arc(cx, cy, 2, 0, Math.PI * 2);
          ctx.fill();
        } else if (t === 'o') {
          ctx.fillStyle = '#ffe1a8';
          ctx.beginPath();
          ctx.arc(cx, cy, pulse, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  /**
   * Walls + door count as wall for the edge-glow check; corridors and
   * out-of-bounds tunnel cells do not.
   */
  _isHardWall(col, row) {
    const t = this.tileAt(col, row);
    return t === '#' || t === '-';
  }
}

export { TILE_SIZE, COLS, ROWS };
