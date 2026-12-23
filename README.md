# VR Playground

Small WebXR experiments, served with GitHub Pages: https://vdewillem.github.io/vr-playground/

- `live-wire/` — LIVE WIRE, a VR buzz wire game (single HTML file, three.js from CDN)
- `driftwood/` — DRIFTWOOD, a VR raft survival game (single HTML file, three.js from CDN)
- `chitin-watch/` — CHITIN WATCH, a VR tower defence shooter (single HTML file, three.js from CDN; co-op test: the tower player hosts, a desktop partner joins with a 4-character code via PeerJS and holds a post on the colony wall. Add `&net=local` to test with two tabs in one browser)
- `knock-on/` — KNOCK-ON, a VR chain-reaction puzzle game inspired by The Incredible Machine (single HTML file, three.js + cannon-es from CDN)

- `notes/` — FIELD NOTES inbox: open it on your computer while you play. In a game, hold X on the left controller (desktop: N) and talk; the note arrives here with a snapshot of what you saw and the game state, can be transcribed in the browser, and downloaded as a zip. Games plug in `shared/fieldnotes.js` (AEROSTAT and TUIN so far). Add `?notes=local` to a game and the inbox to test in one browser without the network.

Add a new experiment as its own folder with an `index.html` and link it from the root `index.html`.

The root page is sorted by last change, newest on top. When you add or change an experiment: move its card to the top, update its date, and add or refresh a 480x270 screenshot or graphic in `thumbs/<folder>.jpg` (or `.svg`).
- `sfeer/` — SFEER, an atmosphere sampler with nine portal worlds (raymarching, splats, point clouds; single HTML file, three.js from CDN)
- `aerostat/` — AEROSTAT, a calm VR zeppelin flight over a splat forest with mooring goals (single HTML file, three.js from CDN)
- `plafond/` — Plafondsferen, not VR: ambient scenes for a ceiling projector, played as pre-rendered 720p MP4 loops so weak TV browsers cope; `plafond/live/` is the WebGL shader page the loops were rendered from
- `laadrobot/` — LAADROBOT, not a game: animated 3D concept of a DIY three-axis charging robot (X along the car, Z height, Y insertion) holding the Tesla mobile charger; orbit on desktop or view at real scale in VR (single HTML file, three.js from CDN)
- `stofjacht/` — STOFJACHT, a passthrough (immersive-ar) vacuuming game in Dutch: one controller strapped to the tube of a stick vacuum, a pivot calibration finds the nozzle joint, then you mark the room corners (or stair treads, left and right) and vacuum up virtual dust. Rewards per player are set in `PLAYERS` at the top of the file; totals live in the headset browser's localStorage. "Probeer op desktop" runs a mouse-driven test without a headset (single HTML file, three.js from CDN)
- `trapveger/` — TRAPVEGER, not a game: animated 3D concept of a stair-sweeping robot built from LEGO Boost 17101 (Move Hub drives, external motor as a winch on a rope anchored at the top, colour/distance sensor finds the tread edge, a lint roller picks up cat hair); orbit on desktop or view at real scale in VR (single HTML file, three.js from CDN)
- `tuin-lopen/` — TUIN LOPEN, not a game: the back garden of the TUIN design as a real-time 3D model with light baked in Blender Cycles (lightmaps, vertex light, Blender's own colour view as a lookup table), about 300k triangles. Real steps plus hopping with the trigger or stick, snap turn; B/Y swaps between three terraces, A goes to the next spot, hold X (N on desktop) for a field note. If the headset drops below 62 fps the grass thins out by itself; every note records the frame rate.
- `tuin/` — TUIN, not a game: garden, driveway and carport design (in Dutch), eight viewpoints at four moments (spring barbecue, 8 am in autumn, 5 pm in winter, summer evening). Path-traced 8192x4096 panoramas (Blender Cycles) projected on a depth mesh, with a second layer behind cars and furniture, so the view follows your head (6DoF within about 70 cm). Rings hop between viewpoints, A (desktop: D or space) switches the moment, hold X (desktop: N) for a field note. Files in `tuin/beeld/`: `<viewpoint>_<moment>.webp`, `_s` = 4096 px for phones, `_b` = back layer, `_1.bin`/`_2.bin` = depth meshes (gzip), `_t` = thumbnail. Cars adapted from Khronos Car Concept (CC BY 4.0), logos removed
