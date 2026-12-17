# Baari 3D street: build plan in code

Dec 17, 2026 · @god

One 60 m chunk of a dense Kashmir lane at night, built entirely in three.js code: 12 homes in uneven, pressed-together buildings, one pole-mounted transformer on a steel frame, and a tangle of service wires that visibly connects every home to it. Every window, wire and the transformer reflect the simulation live.

## Scene layout

Units are metres. The lane runs along the X axis, from x = 0 to x = 60. Z is across the lane, and Y is up.

```
  z=+11 ........ back walls / mountains far behind (z=-120, silhouette) ........
  z=+4..+10  [B7 ][B8   ][B9 ][ B10  ][B11][B12 ]   north row (frontage z=+4, setbacks 0-0.8 m)
  z=+3       ~~ open drain + snowbank ~~       P3          P4
  z=-3..+3   ============== LANE (6 m wide, packed snow + slush ruts) ==============
  z=-3       ~~ snowbank ~~   P1   [TX on frame]   P2
  z=-4..-10  [B1  ][B2][  B3  ][B4 ][B5   ][B6 ]   south row (frontage z=-4)
             x=0                     x=22                                   x=60
```

**Buildings (12, one home each, to keep the simulation mapping simple):**

- Widths of 4-6.5 m, packed with gaps of 0-0.3 m so they look pressed together. Depth 6-8 m.
- Heights vary: 2 storeys (6.4 m), 3 storeys (9.6 m), and one 4-storey block. Never two equal heights side by side.
- Frontage setback per building is random, 0-0.8 m, so the street line is jagged.
- Roofs are mixed: 7 steep pitched tin roofs (the Kashmir signature) and 5 flat concrete roofs with a parapet and water tank.
- Ground floors: 4 have shop shutters (an evening market lane), 8 are homes with doors.
- The seed is fixed (e.g. 42) so the layout is identical every load and in both twin copies.

**Transformer:** on the south side at x = 22, offset 0.8 m into the lane from the snowbank. It’s off-centre on purpose, so wires to the far homes at x = 50-60 run long and visibly sag. This tells the story that the far end has the weakest supply.

**Poles (4):** P1 x = 8, P2 x = 36 (south); P3 x = 28, P4 x = 52 (north). Spacing is deliberately uneven. Tilt each by a random 0-3°.

**Wires:**

- Main line: 3 conductors running TX → P1 and TX → P2 → P4, crossing the lane at P2-P3.
- Service drops: each home gets 1-2 wires from the nearest pole or the TX to an anchor on its facade, at random heights (4.5-7 m).
- Clutter: about 10 extra cables (TV, internet) between buildings, which makes the “irregular wire” look.

**Camera:**

- Hero view: at (-6, 14, -16), looking at (24, 3, 2). An elevated three-quarter view down the lane, with the transformer in the left third of the frame.
- Video pan: a 20-second dolly along x from 0 to 30.
- Interaction: orbit is limited to a 60° arc with zoom clamped, so users can never see the empty “end of the world”. The far end closes with a building that turns across the lane.

## The kit

Each item is one function in `web/src/street/kit/`. Each returns a `THREE.Group` and takes a seeded `rand()`, so the result is varied but repeatable.

| Function | How to build it | Key details |
| --- | --- | --- |
| `building({w, d, floors, roof, shop, rand})` | Box per floor (3.2 m) with a 0.15 m slab lip between floors; facade split into bays of 1.6 m | 1 in 3 buildings get a 0.9 m deep balcony on floor 2 with a railing (thin box rails); a drainpipe cylinder on one corner; random small offsets per floor (±0.05 m) so it’s not too perfect |
| `window({lit})` | Recessed 0.12 m: frame of 4 thin boxes, wooden shutters as 2 planes slightly ajar, glass plane behind | The glass plane is the one material the simulation drives (see linking). 2-3 windows per floor facing the lane |
| `pitchedRoof({w, d, color})` | Two planes at 35° with an overhang of 0.4 m; ribbed tin via a stripe normal map or thin ridged boxes | Colours: faded green #4F6B4F, rust red #7A3B2E, blue #3D5A7A, grey tin #8A8F93. Snow cap on top (see materials) |
| `flatRoof()` | Parapet walls 0.9 m, a black water tank cylinder (Sintex-style), and a dish | Good silhouette against the sky |
| `shopFront({w, sign})` | Rolling shutter as a plane with a ribbed texture; a 1.2 m deep tin awning; a sign board above | Shutter half up on 1-2 shops with warm light inside |
| `sign(text, colors)` | A box 0.08 m deep with a canvas texture; text drawn in a Devanagari and Urdu web font | Write your own names (“Mir Kiryana”, “Gul Electricals”, “Kashmir Medicos”). Never copy real brands |
| `transformer()` | Steel frame: 4 legs of L-section (two thin boxes each), 2.5 m high platform, cross bracing. Tank: a 1.2 × 0.8 × 1.1 m box with radiator fins (12 thin boxes per side), conservator cylinder on top, 3 HT and 4 LT bushings (stacked small cylinders), a fuse box on one leg, and a red “DANGER” plate | The emissive “health” strip and the spark point are attached here. This is the hero object, so give it the most detail |
| `pole({h, tilt})` | Tapered cylinder (concrete grey or rusted rail-pole), 9 m, with 1-2 crossarms, insulators (small cylinders), a junction box, and a streetlight arm with a sodium lamp | Random tilt of 0-3° and random extra boxes, like a meter or a cable coil |
| `wire(a, b, sag)` | A catenary approximated by a quadratic curve from a to b with mid-point lowered by `sag = 0.02-0.06 × length`; build as a `TubeGeometry` of radius 0.012 m | Main lines: thicker (0.02 m). Clutter: random sag and slight bundling. Every home’s service wire has an id so it can glow |
| `acUnit()`, `heaterVent()` | A box with a fan grille (circle texture); a small vent box with a stub pipe | Place 1-2 per building on the facade at random heights; in Kashmir also bukhari chimney pipes poking out of walls |
| Props: `bin()`, `cart()`, `crates()`, `scooter()`, `chair()` | Boxes and cylinders; a scooter can be a CC0 glTF from Poly Pizza | Clustered near the TX and at shop fronts, not evenly spread |
| `tree()` | Trunk cylinder plus 3-5 branching bare limbs (recursive, 3 levels) | 2-3 chinar or poplar trees, leafless, with snow on branches |
| `ground()` | Lane plane with 2 darker slush ruts; snowbanks as stretched, flattened spheres along both edges; an open drain strip | A slight dip in the lane centre |
| `backdrop()` | Mountain silhouette as a low-poly ridge mesh at z = -120 in deep blue, faded by fog | Gives depth for free |

Irregularity is what makes it believable. Every repeated item gets random scale (±8%), rotation (±3°) and offset. Nothing aligns to a perfect grid except the lane.

## Materials, lighting, winter and night

**Materials:** `MeshStandardMaterial` throughout. Around 8 shared materials, reused everywhere:

- Plaster, in 4 tints (cream #D8CBB0, pale green #A9B79A, faded pink #C9A9A0, grey #A7A9A6). Each uses one shared procedural grime texture, a 512 px canvas of noise plus vertical drip streaks, multiplied over the base colour. Use a different UV offset per building so the stains don’t repeat.
- Brick for exposed ground floors (a canvas-drawn brick pattern), concrete for slabs, rusted metal for the TX frame and shutters, galvanised tin for roofs, and wood for shutters.
- Glass, the one live material: emissive colour and intensity are set per window.

**Winter:**

- Snow on every upward-facing surface: roof planes, ledges, balcony rails, the TX platform. Generate a thin white slab 0.05-0.15 m thick, offset upward and slightly rounded. Using `geometry.computeVertexNormals` with a normal.y > 0.7 filter works for flat tops; for pitched roofs, add a white plane on top.
- Icicles: thin cones under 3-4 roof edges.
- Falling snow: 3,000 `Points` with a soft round sprite, drifting down and sideways, wrapping at the bottom.
- Breath of the street: light chimney smoke from 2-3 bukhari pipes (a few transparent sprites rising, only on “heater on” homes).

**Night lighting:**

- Moonlight: a `DirectionalLight` with cold blue #9DB7E0, intensity about 0.5, casting soft shadows. Keep the shadow map to 2048 px over the hero area only.
- Ambient fill: a `HemisphereLight` with sky #1B2A3A and ground #0D1218, low intensity.
- Street lamps: 2 sodium-orange `PointLight`s (#FFB25A) on poles P1 and P4. Turn them off when the transformer trips.
- Windows: emissive only, no real lights (cheap). Bloom makes them glow.
- Post-processing: `UnrealBloomPass` (threshold 0.8) plus subtle vignette. Fog: `FogExp2` #0E1820 at density 0.018.
- Tone mapping: ACESFilmic, sRGB output.

**Lighting states the scene must show:**

| State | What changes |
| --- | --- |
| Normal evening | Street lamps on, mix of warm and orange windows, transformer strip green |
| Power cut | All windows go dark over 0.5 s, lamps off, snow keeps falling; a faint candle flicker in 2 windows |
| Restore, Today | All windows slam orange at once, the TX strip goes amber then red, a hum shake on the TX (0.02 m jitter), then a spark burst and everything goes dark |
| Restore, Baari | Windows light in waves, blue numbered badges over waiting homes, the TX strip stays green or amber |

## Linking the scene to the simulation

The scene is a pure function of the latest telemetry message. It never makes decisions itself.

**Mapping (fixed at load):** `homes[i]` in the telemetry maps to building `B(i+1)`. Each building keeps references to its 2-3 lane-facing windows, its service wire, its badge sprite and its chimney emitter. Store this as `streetIndex = {homeId: {windows, wire, badge, smoke}}`.

**Per telemetry tick (1 per second in live mode):**

| Telemetry field | Visual | Rule |
| --- | --- | --- |
| `grid` (power on or off) | All windows, lamps | Off means windows dark (emissive 0) and lamps off |
| `homes[].heaterOn` | Window colour | Heater on: orange #FF6A3D, intensity 2.5. Off but powered: warm #FFD9A8, intensity 0.8 |
| `homes[].granted` false while `want` true | Blue badge with `queuePos` number | A sprite 1 m above the roof; numbers update live |
| `homes[].tIn` | A temperature label on hover or click, plus a blue tint on the window glass when below 10 °C | Gives cold a visible cue |
| `homes[].heaterOn` (again) | Service wire glow and chimney smoke | Wire emissive at low intensity when drawing heavy load; smoke sprites |
| `loadPct` | TX health strip colour and hum | Under 80% green, 80-100% amber, over 100% red with pulse, over 130% jitter |
| `tripped` | Spark burst, then darkness | 40 short-lived orange particles from the bushing, a white flash light for 0.15 s, then all windows and lamps off |

**Transitions:** tween colours over 400-600 ms so changes feel physical, not flickery. Waves of Baari grants look best when each window lights 120 ms after the previous one.

**Twin mode:** build the street once, then `clone()` it for the second world (sharing geometry and materials), driven by the second telemetry stream. Render both in one canvas using two viewports side by side, which is cheaper than two WebGL contexts.

**Interaction:**

- Hover a building: outline it and show a small card (“Home 7 · 6.2 °C · 3rd in line · heater 2 kW”).
- Click the transformer: card with load %, hot-spot °C and a mini sparkline.
- A judge’s Telegram home: mark one building with a gold pin, “You”. Its window lights when their phone gets “Your turn”.

**Mock first:** a `mockTelemetry.ts` replays a recorded evening (exported from `python -m sim.cli`) so the whole scene is built and tuned before IoT Core is connected.

## Build order, prompts and performance

Look at the screen after every step. Commit each step separately.

| # | Step | Time | Done when |
| --- | --- | --- | --- |
| 1 | React Three Fiber canvas, camera at the hero view, ground, lane, fog, moonlight | 30 min | Empty snowy lane at night |
| 2 | `building()` + `window()` + `pitchedRoof()`; place 12 by the seeded layout | 2 h | Jagged row of houses on both sides |
| 3 | `transformer()` on its frame at x = 22 | 1.5 h | It reads clearly as an Indian pole transformer |
| 4 | `pole()` × 4 + `wire()` main lines + service drops + clutter | 1.5 h | Messy, believable wiring tying every house to the TX |
| 5 | Materials: grime texture, tints, tin roofs, snow caps | 1.5 h | Looks lived-in, not plastic |
| 6 | Telemetry link with mock data: windows, badges, TX strip, trip effect | 2 h | A full evening plays out on its own |
| 7 | Bloom, lamps, falling snow, chimney smoke | 1 h | **Checkpoint: screenshot-worthy** |
| 8 | Props: shop fronts, signs, AC units, bins, cart, trees, backdrop | 2 h | Rich but uncluttered at the hero view |
| 9 | Twin viewports, hover cards, “You” pin, video camera path | 1.5 h | Ready to film |
| 10 | Swap mock for live IoT data | 30 min | Same behaviour, live |

About 14 hours of work: steps 1-6 by Thursday night, 7-10 on Friday.

**Starter prompts for Claude Code (one at a time):**

1. “In web/src/street, set up a React Three Fiber scene: lane 60 m along X, 6 m wide, snow ground, FogExp2 #0E1820, a blue moon DirectionalLight with shadows, ACES tone mapping, camera at (-6,14,-16) looking at (24,3,2). Use the seeded random helper in kit/rand.ts.”
2. “Write kit/building.ts per the spec in docs/street-plan.md \[paste the building, window and roof rows\]. Then lay out 12 buildings from layout.ts with seed 42.”
3. Continue the same way for each row of the kit table.

**Performance budget (check with `r3f-perf`):**

- Under 150 draw calls: merge each building’s static meshes with `mergeGeometries`, and use instancing for windows, fins, rails and snow points.
- Under 300k triangles for both twin copies together.
- Textures: 3-4 canvas textures at 512 px, shared. No downloaded textures needed.
- 60 fps on an integrated-GPU laptop at 1080p. If not, drop shadows to 1024 px first, then bloom.

**Fallback:** if step 7 isn’t reached by Friday noon, keep what exists (steps 1-6 already tell the story) and spend the time on the video.
