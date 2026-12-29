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

Connect this repository to the existing Vercel project and use `main` for production. Keep the root directory at `./`. The included `vercel.json` runs `npm run build`, serves `dist/` and configures `api/race.js` for online play.

For multiplayer, enable Vercel WebSockets and keep the Upstash credentials in the project's server environment. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` or the equivalent `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Use a separate store for previews. Solo play needs no Redis credentials.

## Build and verify

```sh
npm run build
npm run lint
npm test
npm run check:game
```

- Edit the game, controls, article and Three.js rendering in `realism/source/`. The build writes the client, its decoding worker and the device-specific assets to `dist/`. Keep the generated directory out of Git.
- The match server in `server/` uses the same race simulation as the client. The API admits one owner and one friend. Rooms expire after 15 minutes without updates.
- The 20 files under `public/assets/` hold the compressed 3D models, lighting, materials, contact data and original audio. The scene tests unpack them locally into `realism/assets/`. The MP4 is a fallback for browsers without WebGL 2.
- The first build prepares full and compact models. Unchanged models are reused on subsequent builds. Each browser requests 15 opening assets, about 55.9 MB on desktop or 43.7 MB on compact devices. These figures exclude the page and JavaScript.
- The five celebration assets download after the first race or demo starts. Content-specific URLs let the browser reuse unchanged data on later visits. The generated files include both model sets, so the full build directory is larger than one player's download.
- During initial loading the renderer prepares race shaders with a small offscreen draw. At the first break between races it prepares the pavilion and both winners. The demo prepares the stage directly because it has no intermission.
- The photo finish lasts 3.35 seconds. The six-second dance and its music start together on the frame following the first podium draw. A delayed stage leaves the race result and rematch controls available.
- `npm test` checks the web build, multiplayer service and client controls. `npm run check:game` checks movement, light, water, camera views and mobile geometry.

## Artwork

The 58 track lamps and eight pavilion lamps use the same fluted brass profile. Nearby castings have finer curves and wick detail. The entrance opens onto the paddy with the teams identified by harness colour. The coconut trunks, fruit and moving fronds follow the 19 tree positions along the course.

The victory pavilion takes inspiration from the carved timber supports and courtyards of coastal Karnataka. Visual references include [Sahapedia’s study of guttumanes](https://www.sahapedia.org/many-facets-guttumanes-tulunadu) and [the woodwork at Kodialguthu](https://thekeybunch.com/kodialguthu-mangalore/). The doorway, screens, tilework and flower decorations are an original arrangement for the game.

At the trophy lift, the dancers’ pleats, trains, garlands and earrings follow the turns and landings. The result screen keeps a gentle salute while the cup remains raised. Reduced motion disables the continuing salute and stride camera movement.

The game depicts a stylised festival in the Kundapura region. The 300-metre course and royal setting are creative choices. The characters use Blender and MPFB with MakeHuman System Assets. The lighting uses Greg Zaal’s *Venice Sunset* from Poly Haven. Three.js draws the sky, water, crowd, runners, buffaloes and Yakshagana performers in real time.
