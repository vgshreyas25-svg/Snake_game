# Snake — Multiplayer TypeScript Arcade

A multiplayer TypeScript + HTML5 Canvas Snake game ready for one-click Vercel deployment.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fvgshreyas25-svg%2FSnake_game)

## Features
- **Modes:** Solo, 2-Player Local (`Arrows` vs `WASD`), Arena vs AI Bots, and Online Room Multiplayer (WebRTC via PeerJS).
- **Distinct Snake Colors:** Each player/bot has a unique color palette and live HUD badge.
- **Snake-vs-Snake & Obstacles:** Hitting walls (Classic mode), inner grid obstacles, or another snake's body eliminates the snake—and fallen snakes drop food along their body.
- **Power-ups:**
  - **Nitro (`⚡`):** Speeds up the snake that eats it for 5 seconds.
  - **2× Coin (`2×`):** Doubles food score for 10 seconds.

## Development
```bash
npm install
npm run dev      # Start Vite dev server
npm run build    # Typecheck + production bundle in dist/
npm test         # Run Node unit tests
```
