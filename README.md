# Wurstscheibers

A two-player browser game. Each snake's tail grows forever and never disappears,
so the arena fills up until somebody hits something. Snakes that leave one side
come back on the opposite side.

Missiles explode on whatever they hit, including the edges of the arena, which
they can't pass through. A head inside the blast dies, your own included. Any
tail inside the blast is destroyed, so you can shoot your way out of a corner.
A blast also sets off every missile it touches.

Red boxes all look alike. Drive into one to change your own weapons for the rest of the round:

| Box | Effect |
|---|---|
| Mega Blaster | Your blast radius doubles |
| Pixie Blaster | Your blast radius shrinks to 40% |
| Wurst Schieber | You fire five shots at once, spread wide |
| Rapid Fire | You shoot much faster |

Rapid Fire shots are spaced just beyond the normal blast radius. With your own
Mega Blaster they set each other off, all the way back to your own head.

## Run it

Needs Node 20 or newer. There is nothing to install.

    npm start        # http://localhost:4747
    npm run dev      # same, restarts when server or shared code changes
    npm test

| | Steer | Shoot |
|---|---|---|
| Alone | Arrows or WASD | Space or Enter |
| Two players, left | WASD | Space |
| Two players, right | Arrows | Enter |

Hold the shoot key to keep shooting. Esc pauses. The Harmless computer never
shoots, which is handy for trying things out. "Tune the rules" in the menu changes speed, blast size, reload time
and arena size.

Settings: `PORT` (4747), `HOST` (127.0.0.1), `DATA_DIR` (`data/replays`).

## How it fits together

    shared/sim.js      the rules: deterministic, one step per tick
    shared/session.js  a running game; records every input
    shared/replay.js   plays and verifies recordings
    shared/bot.js      the computer player
    server/            serves the game, stores replays as JSON files
    client/            drawing, keyboard, sound, screens

**Replays** store the rules in force, the random seed and each input and its tick, not video, so
a game is a few KB. The server replays every upload and works out the winner
itself. Each game gets a link, `/r/<id>`. Games you quit are saved as unfinished,
and games finished while the server is down upload later.

If you change `sim.js` so that an old game would play out differently, bump
`SIM_VERSION`. Changing default numbers is safe, because each replay carries its own.

## Not built yet

Online play and the lobby. The plan is for the server to run `GameSession` as the
referee: browsers send inputs over a WebSocket, the server ticks the game and
broadcasts the inputs, and the recording is saved where the game is run.
