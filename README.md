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
