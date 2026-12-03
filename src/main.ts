import './style.css';
import { Game } from './Game';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const game = new Game(canvas, hudRoot);
game.start().catch((err) => {
  console.error('Failed to start GTA: EARTH:', err);
  hudRoot.innerHTML = `<div style="padding:24px;color:#ff6b6b;font-family:monospace;">Failed to initialize WebGPU/WebGL2 game engine: ${String(err)}</div>`;
});
