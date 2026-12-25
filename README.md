# Kambala

Race a pair of buffaloes down flooded paddy lanes in coastal Karnataka. Choose Red or Blue and win three heats to lift the cup, or invite one friend to a best-of-three match.

Hold **↑** to run and tap **Space** to swing the cane. **C** changes the camera. On touch screens, hold the left pad and tap the right pad. The home screen also includes an illustrated history of Kambala.

## Run locally

Use Node.js 24 or newer. In the repository root, run

```sh
npm ci --ignore-scripts
npm start
```

The server prints a local address and opens the browser on macOS. To test a match, join the invitation from a second browser profile. Local rooms live in memory and close when the server stops.

## Deploy with Vercel

Connect this repository to the existing Vercel project and use `main` for production. Keep the root directory at `./`. The included `vercel.json` runs `npm run build`, serves `public/` and configures `api/race.js` for online play.

For multiplayer, enable Vercel WebSockets and keep the Upstash credentials in the project's server environment. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` or the equivalent `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Use a separate store for previews. Solo play needs no Redis credentials.

## Build and verify

```sh
npm run build
npm run lint
npm test
npm run check:game
```

- Edit the game, controls, article and Three.js rendering in `realism/source/`. The build generates `public/game.js` and `public/index.html`.
- The match server in `server/` uses the same race simulation as the client. The API admits one owner and one friend. Rooms expire after 15 minutes without updates.
- The 20 files under `public/assets/` hold the compressed 3D models, lighting, materials, contact data and original audio. The scene tests unpack them locally into `realism/assets/`. The MP4 is a fallback for browsers without WebGL 2.
- `npm test` checks the web build, multiplayer service and client controls. `npm run check:game` checks movement, light, water, camera views and mobile geometry.

## Artwork

The game depicts a stylised festival in the Kundapura region. The 360-metre course and royal setting are creative choices. The characters use Blender and MPFB with MakeHuman System Assets. The lighting uses Greg Zaal’s *Venice Sunset* from Poly Haven. Three.js draws the sky, water, crowd, runners, buffaloes and Yakshagana performers in real time.
