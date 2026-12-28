# Jet Valley

A three.js game: fly a jet through an endless valley.

- Play: open `dist/index.html` in a browser.
- Build: `npm install`, then `npm run build`. The source is in `src/`.
- `dist/online/index.html` is a copy for publishing as a web page. It leaves out video recording, which such pages cannot save.
- Controls: W/S climb and dive, A/D turn, Shift boost, Space brake, R record a video. On touch screens, drag to steer.
- Tricks: Q/E barrel roll (hold to keep rolling), F loop, G turn back over the top, X cobra, V upside down (hold), C on its side (hold). Touch screens have a button for each. Rolls also work inside a loop. The code is in `src/stunts.js`.
- Frame time of each effect: add `#perf` to the end of the address.
- The display font is Barlow Condensed (SIL Open Font License 1.1, The Barlow Project Authors).

## Scenes and solid things

A bridge stands every 2.6 km with a scene after each one: city, harbour, castle, wind farm with balloons, or rock arches, in random order (the first is always the city). Bridges, buildings, ships, cranes, turbines, balloons and rock are solid: touch one and the jet crashes. Trees, cars, lamp posts and wingmen are not. The order is in `src/layout.js`, the scenes in `src/scenes.js`, and the bridges, towns, roads and hit test in `src/landmarks.js`.

## The game

- **J** fires the guns (hold it), **K** fires a missile. Keep an enemy near the middle of the screen for half a second to lock on. On touch screens the guns fire by themselves when lined up, and there is a Missile button.
- Enemies come in waves, with an airship every fourth wave. A roll, a loop or any other trick at the last moment throws a missile off. A loop, the turn back, the cobra or hard braking makes an enemy behind you fly past.
- The shield refills after five seconds without a hit, and missiles come back one by one.
- Tricks, close calls, low flying, bridges and enemies give points. Each one raises the combo, which multiplies all points until it runs out.
- Missions follow one another. Each pays extra points and refills shield and missiles.
- The sky moves from sunset through dusk, night, a storm and sunrise to morning, about a minute each.
- After a crash the panel shows the score with a slow-motion replay behind it. **Enter** flies again.
- Points add up over all flights and unlock three more jets. **1** to **4** choose one, after a crash or when paused.
- **P** pauses, **M** turns the music on and off. The best score, total and jet are kept in the browser.

Code: `play.js` (rules, points, waves), `fight.js` (enemies, guns, missiles), `foes.js` (their models), `missions.js`, `weather.js`, `hangar.js` (the jets), `replay.js`, `hud.js`.
