# Dead Weight

A 2-player Victorian gothic physics co-op coffin-carrying game powered by **Cloudflare Workers + Durable Objects**.

Carry Lord Pendelton across **4 handcrafted acts** — cobblestone village streets, snowy alpine ski slopes, a pitching storm steamboat, and a flooded subterranean crypt — without letting him slide out of the casket (or catch him mid-air if he pops out!).

## Play Modes

- **Same Phone · 2P Landscape Mode** — Lay one phone horizontally between two players with independent multi-touch controls (`P1 Rear` on the left, `P2 Front` on the right), or share a desktop keyboard (`WASD` + `Arrow Keys`).
- **Play With a Friend Online (Link / QR Code)** — Create a live room backed by a Cloudflare Durable Object, scan the QR code or share the invite URL, swap Rear/Front roles, and coordinate with quick in-game emotes (`JUMP!`, `DUCK!`, `WAIT!`, `GO!`).

## Development

```bash
npm install
npm run dev          # Frontend Vite dev server
npm run dev:worker   # Cloudflare Worker + Durable Objects local dev
npm test             # Run unit tests
npm run deploy       # Build & deploy to Cloudflare Workers
```
