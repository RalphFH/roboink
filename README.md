# RoboInk

[**Open the gallery**](https://ralphfh.github.io/roboink/) · [Download v0.5.0](https://github.com/RalphFH/roboink/releases/tag/v0.5.0)

**Seven interactive robot demos in line art.** Test a walking humanoid, deflect a football or pull a sample rack. Each task runs locally in MuJoCo WASM and supports offline use and embedding.

[Run locally](#run-locally) · [Embed a task](#embed-a-task) · [Bring your own robot](#bring-your-own-robot) · [中文说明](README.zh-CN.md)

![A robot serving coffee at a desk](public/previews/serve.webp)

## Seven tasks across six robot configurations

Ink is the default. Switch to **Solid** for shaded materials. Cycle the featured demo with the arrows, hover over a card to preview its motion or press its action button for live physics.

| Scene | Intervention | Controller |
| --- | --- | --- |
| Humanoid · Crosswind [`#stride`](https://ralphfh.github.io/roboink/#stride) | **Push torso**, pull the G1 or click the track | Pretrained walking actor, 29 joint targets at 50 Hz |
| Quadruped · First touch [`#strike`](https://ralphfh.github.io/roboink/#strike) | **Deflect ball** or drag the ball into a different line | Ball-aware steering plus a Go1 walking policy |
| Quadruped · Ridge run [`#ridge`](https://ralphfh.github.io/roboink/#ridge) | **Side gust**, pull the trunk or click the floor | Go1 traverses five steps with no terrain map |
| Dexterous hand · Quarter turn [`#hand`](https://ralphfh.github.io/roboink/#hand) | **Nudge cube** or drag it mid-turn | A 24-joint Shadow Hand uses pose feedback on optimized references and checks three fingertip contacts |

[Go1 and G1 model and policy provenance](tools/vendor/playground/README.md) covers MuJoCo Playground and MuJoCo Menagerie. Orange arrows mark applied forces and footprints show sampled contact positions. These locomotion scenes use foot contacts for the ground and terminate on excessive tilt.

### Three tasks with paired controller comparisons

Both tabletop scenes pair a [UR5e](tools/vendor/ur5e/README.md) with the same [Franka Panda Hand](tools/vendor/panda/README.md). Joint models, actuators and meshes come from MuJoCo Menagerie. Fingertip friction holds the free cup or rack. Pull hard enough and the rack can slip out. This mounting has only been tested in simulation.

| Scene | Intervention | Learned action | Comparison |
| --- | --- | --- | --- |
| Coffee break · single arm [`#coffee`](https://ralphfh.github.io/roboink/#coffee) | **Slide coaster** or drag the mint coaster while the cup is in the air | 4 → 32 → 2 at 50 Hz, XY velocity from target error and cup velocity | Fixed target aims at the original spot |
| Sample transfer · dual arm [`#lab`](https://ralphfh.github.io/roboink/#lab) | **Press rack** or tug the rack down during transfer | 3 → 32 → 1 at 100 Hz, shared jaw target from left and right slip and mean slip rate | Fixed grip commands a constant 28 mm gap |
| Gantry crane · [`#crane`](https://ralphfh.github.io/roboink/#crane) | **Push load**, pull the crate, or click the floor to retarget | 8 → 40 → 2 at 50 Hz, motor forces from position errors, swing and rates | Path PD tracks a 4.6 s cycloidal route |

The cover loop is a preview. Clicking a disturbance button starts a live MuJoCo simulation on the card. **Retry with…** restarts from the same initial state and applies the preset at the same time. The solid line shows the current response. The dashed line shows the previous preset run up to the switch. Dragging or intervening again clears the reference. Each point preserves the peak across 20 ms of 500 Hz physics for the first four seconds.

Use **Open demo** to change controllers in place, slow time, orbit or record a rollout. **Inspect policy** reads normalized inputs and scaled output commands from actual forward passes. Recordings replay joint positions and optional targets. Replay disables live inference and interaction with the objects.

## Run locally

Use Node.js 22.12+ and a WebGL 2 browser.

```sh
npm ci
npm run dev
```

Open the printed URL. Run `npm run standalone` to build both `dist/` and a self-contained `portable/RoboInk.html`. Run `npm run preview` to serve the build locally. No inference server is required.

## Embed a task

Serve `dist/` from a static path and replace `/roboink/` with that path.

```html
<iframe src="/roboink/?embed=1&amp;task=coffee" title="Coffee break" allowfullscreen
  loading="lazy" style="width:100%;aspect-ratio:1.56;min-height:320px;border:0;border-radius:16px"></iframe>
```

Choose `coffee`, `lab`, `stride`, `strike`, `ridge`, `hand` or `crane`. Optional query parameters include `paused=1` and `view=solid` or `view=regions`.

## Bring your own robot

Add a task to `tasks` in [src/project.js](src/project.js). Multiple tasks open the gallery. A single configuration opens its scene directly. Give each entry a unique `id`, `title`, `xml`, `camera` and either `live` or `recording`. Set one `configuration` and list the control `methods` as an array. Set `prompt` to describe the interaction. Positive `pin` numbers rank cards within each selection, lowest first. The first match expands. The sidebar stays grouped by configuration. To add an inline action, provide a `trial` as in [common.js](src/cells/common.js). Paths are relative to `public/`, except mesh and include files in `assets`, which are relative to the XML. List model notices under `notices` using paths such as `licenses/panda.txt`.

In development, open `/tools/preview.html?task=coffee` with your task ID. Set `coverTime` and `coverCamera`, click **Save WebP cover**, then place the WebP under public and set its path in `cover`. A looping `motion` preview plays when the card is first in the current selection. For a policy inspector, supply `weights` and `policyInfo` as in the crane example. Call `compileMLP(ctx.weights)` to expose the same forward pass to the inspector.

### Play a recorded rollout

Place the MJCF model in `public/local/scene.xml`. Save a uniformly sampled array of shape `[frames, model.nq]` in model joint order. Quaternions use wxyz. With Python 3 and NumPy installed, run

```sh
python3 tools/export_rollout.py poses.npy public/local/run.json --fps 50
```

The exporter also accepts an NPZ with `qpos` and a scalar `fps`. Replace the contents of `src/project.js` with a configuration like this one, adapting the camera to the model.

```js
export const project = {
  id: 'my-robot', title: 'My rollout',
  xml: 'local/scene.xml',
  recording: 'local/run.json',
  assets: [], // e.g. ['meshes/link.stl', 'gripper.xml']
  camera: { eye: [.6,-1.7,1.1], focus: [0,0,.3], width: 1.6, height: 1.4 },
  lineWidth: 2.2,
  style({ body, rgba }) {
    return { ink: body === 'object' ? '#ffce32' : '#101317', solid: rgba.slice(0,3) }
  },
}
```

### Run a live controller

Set `live` to a factory that takes `{ mj, model, data, weights }` and returns an initialized controller with `reset()` and `step()`. Each step advances one physics step. A project with both `recording` and `live` starts in replay mode. See [crane.js](src/cells/crane.js) for a motor controller and a scripted baseline, or [lab.js](src/cells/lab.js) for a learned grip adjustment on top of a fixed route.

To draw trails, set `trail` to a geom name or an array such as `[{ name: 'ball', color: '#ffcf3d', radius: .01, duration: .54 }]`. The viewer samples recent geom positions. Use `metric(data)` to show a pose-derived measurement in live and replay modes. See [coffee.js](src/cells/coffee.js) for cup placement error.

For small dense policies, set `weights: 'local/actor.json'` and use [compileMLP](src/policy.js). Each layer uses `weight[out][in]`, `bias` and a `linear`, `relu`, `elu`, `silu` or `tanh` activation. Optional top-level `mean` and `std` vectors normalize inputs. Match the training code's observation order, normalization, scaling, clipping and control frequency. Check a few fixed observations against the training runtime before relying on a new policy.

### Change the line art

[ink.js](src/ink.js) renders color and region IDs into separate buffers. A screen-space pass compares eight neighbors and strokes region boundaries. In the project's `style` callback, use `region` to merge shapes, `stroke` to adjust brightness, `hidden` to omit collision proxies, and `profile` for a surface of revolution specified by radius–height pairs.

The viewer supports rigid primitives and triangle meshes. It omits textures, transparency, tendons, flexible bodies, height fields and SDF geometry. World coordinates use meters with Z up.

### Check what you share

Git ignores `public/local/`. The production build copies only the declared task inputs, the icon and dependency notices from `public/`. The offline file also embeds the selected data. **Anyone receiving the build can read the included weights and recordings.** To show only a rollout, remove the live code and weights from the project configuration before building. A task URL or hidden navigation does not limit which configured assets are packaged.

## Training and evaluation

[Training](tools/train_cells.py) fits the coffee, sample rack and crane networks to synthetic state and action pairs from analytic teachers on CPU. The controllers read simulator state. Both tabletop tasks use IK and scripted grasp and release phases. The two arms follow a shared route. The cup contains no simulated liquid, the vials are fixed to the rack and the crane uses a rigid suspension of fixed length.

```sh
# Optional regeneration from the repository root, using Python 3.12
python3 -m venv .venv
source .venv/bin/activate
python3 -m pip install numpy==2.5.5 scipy==1.18.1
python3 tools/build_cells.py
OPENBLAS_NUM_THREADS=1 npm run train

# Evaluation uses only Node.js and the checked-in models
npm test
npm run eval:cells
npm run eval:walk
```

[Paired evaluation](tools/eval_cells.mjs) varies only the disturbance time over 20 equally spaced values per scene. It checks the state at six simulated seconds with no retries. All controllers passed without disturbance. Under the preset disturbances, each MLP passed 20/20. Fixed target, 28 mm fixed grip and Path PD each passed 0/20. Mean coffee placement error was 0.87 mm. A constant fully closed command also passed 20/20 and produced less mean peak slip than the grip policy (2.01 vs 6.99 mm). Commanded gaps differ from actual finger separation.

[Locomotion evaluation](tools/eval_walk.mjs) also sweeps 20 impulse times per task. Crosswind reached the goal 16/20 times. Ridge run and First touch each passed 20/20. See [model notes](tools/vendor/playground/README.md) for the simulation assumptions.

Older tabletop tasks, carton carry, insertion and the simplified quadruped remain available for regression tests. See the archived [PPO guide](tools/rl/README.md).

## Credits

The Shadow Hand E3M5 model and meshes come from Shadow Robot Company via [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/tree/c78175e250ba36b0c131b8886bdce64eb77bb22a/shadow_hand) under [Apache 2.0](public/licenses/shadow.txt). RoboInk changes the integration settings and adds a free cube with colored face markers.

The interactive presentation was inspired by [Sydekick Robotics](https://sydekickrobotics.com/blog/training-robots-for-the-factory-floor). RoboInk includes its own renderer, controllers and training scripts. No Sydekick assets or weights are included. Runtime dependencies are [MuJoCo WASM](https://github.com/google-deepmind/mujoco/tree/main/wasm) and [Three.js](https://threejs.org/). Their notices are in [public/licenses](public/licenses).
