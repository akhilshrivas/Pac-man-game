// Keyboard input. Maps Arrows + WASD to a "desired direction" buffer
// and exposes consume-on-read action presses for SPACE / ENTER.

const KEY_DIRS = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  KeyW: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 }
};

export class Input {
  constructor() {
    /** @type {{x:number,y:number}} most recent direction the player asked for */
    this.desiredDir = { x: 0, y: 0 };
    /** @type {Set<string>} currently held movement keys (by KeyboardEvent.code) */
    this.held = new Set();
    /** @type {Set<string>} action presses waiting to be consumed */
    this._pending = new Set();

    window.addEventListener('keydown', (e) => this._onDown(e));
    window.addEventListener('keyup', (e) => this._onUp(e));
  }

  _onDown(e) {
    if (e.repeat) return;
    const dir = KEY_DIRS[e.code];
    if (dir) {
      this.held.add(e.code);
      this.desiredDir = { x: dir.x, y: dir.y };
      e.preventDefault();
      return;
    }
    if (e.code === 'Space' || e.code === 'Enter') {
      this._pending.add('start');
      e.preventDefault();
      return;
    }
    if (e.code === 'KeyP' || e.code === 'Escape') {
      this._pending.add('pause');
      e.preventDefault();
    }
  }

  _onUp(e) {
    if (KEY_DIRS[e.code]) {
      this.held.delete(e.code);
      // If a different movement key is still held, fall back to it so the
      // player keeps steering after lifting the most recent key.
      if (this.held.size > 0) {
        const stillHeld = this.held.values().next().value;
        const d = KEY_DIRS[stillHeld];
        if (d) this.desiredDir = { x: d.x, y: d.y };
      }
    }
  }

  /**
   * Returns true once for each press of the given action.
   * @param {string} name
   */
  isActionPressed(name) {
    if (this._pending.has(name)) {
      this._pending.delete(name);
      return true;
    }
    return false;
  }
}
