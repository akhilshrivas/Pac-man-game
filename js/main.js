// Entry point. Boots the Game once the DOM is ready.

import { Game } from './game.js';

window.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('game');
  const scoreEl = document.getElementById('score');
  const livesEl = document.getElementById('lives');
  const overlayEl = document.getElementById('overlay');

  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error('main: #game canvas not found');
  }

  const game = new Game({ canvas, scoreEl, livesEl, overlayEl });
  game.start();
});
