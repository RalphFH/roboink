# RoboInk

**Interactive 3D robot demos for project pages and live talks.** Turn a MuJoCo scene or a recorded trajectory into line art that visitors can orbit, slow down and replay. With a live controller, they can move objects and see the robot respond.

[Open the live gallery](https://ralphfh.github.io/roboink/) · [Embed a demo](#embed-a-task) · [Offline download](https://github.com/RalphFH/roboink/releases/tag/v0.3.0) · [中文说明](README.zh-CN.md)

| [Bowl stack](https://ralphfh.github.io/roboink/#bowls) | [Ball catch](https://ralphfh.github.io/roboink/#catch) |
| --- | --- |
| ![Vacuum gripper carrying a coral bowl to a blue bowl](docs/preview.png) | ![Orange ball in flight toward a moving catcher](docs/catch.png) |
| [Puck push · IK / PPO](https://ralphfh.github.io/roboink/?task=push&policy=ppo) | [Pole balance](https://ralphfh.github.io/roboink/#balance) |
| ![Arm pushing a yellow puck toward a target](docs/push.png) | ![Cart recovering from a disturbance](docs/balance.png) |

**Try the [PPO push](https://ralphfh.github.io/roboink/?task=push&policy=ppo).** Click the mat to set a target, then switch between IK and PPO to repeat it from the same start. The policy runs in your browser. [Training and evaluation guide](tools/rl/README.md)

## Embed a task

Paste this snippet into a project page to show the [ball catch demo](https://ralphfh.github.io/roboink/?embed=1&task=catch). The simulation and rendering run in the visitor’s browser.

```html
<iframe src="https://ralphfh.github.io/roboink/?embed=1&amp;task=catch" title="Catch a flying ball"
        allowfullscreen loading="lazy"
        style="width:100%; aspect-ratio:1.56; min-height:320px; border:0; border-radius:16px"></iframe>
```

`embed=1` hides the task list and recording tools. Set `task` to `bowls`, `catch`, `push` or `balance`. Add `&policy=ppo` to `?embed=1&task=push` to start in PPO mode. A URL fragment such as `#push` takes precedence. Add `paused=1` to start paused or `view=solid` or `view=regions` for other rendering modes. For your own site, run `npm run build`, check it locally with `npm run preview`, and host the contents of `dist/` in a static directory. Replace the gallery URL in the snippet with that directory. This repository serves its built files from the `gh-pages` branch. Updating `main` alone does not redeploy the site.

## Run locally

Use Node.js 22.12+ and a browser with WebGL 2. The trained weights are included.

```sh
npm ci
npm run dev
```

Open the loopback URL printed by Vite. For a conference talk or a laptop without a network connection, run `npm run standalone` and double-click `portable/RoboInk.html`. The file contains the engine, viewer, models and weights.

## Explore the gallery

| Task | Try this | What controls it |
| --- | --- | --- |
| `#bowls` | Move the blue bowl during a transfer. Drag a nested stack. | A state machine and inverse kinematics (IK) steer the suction cup. Each upright bowl has three slide joints. Switchable constraints approximate suction and nesting. |
| `#catch` | Cycle through five throws. Drag the ball and release to drop it. | A shared 4 → 24 → 1 MLP predicts the two horizontal landing coordinates at 50 Hz. IK and joint servos move the catcher. MuJoCo simulates flight and contact. The dots show past positions. |
| `#push` | Drag the puck, then click the mat to change the goal. | Switch between IK and a learned PPO contact policy. Scripted IK handles approach, lift and recovery in both modes. |
| `#balance` | Pull the tip or press **Nudge** to disturb the pole. | A 4 → 12 → 1 MLP observes cart position, pole angle and both velocities at 100 Hz. The motor receives a force capped at ±55 N. |

**Compare with the MLP off.** In Ball catch, the switch restarts the current preset throw with the arm holding its initial position. In Pole balance, it restarts from the same tilt with zero motor force. Turn the network back on to repeat the trial. Manual perturbations are not replayed by the switch.

Drag the background to orbit, hold Shift while dragging to pan, or pinch/scroll to zoom. Choose **Ink**, **Solid** or **IDs** to inspect the outlines. Space toggles playback when the scene has focus. R resets the task, C resets the camera and F toggles fullscreen.

**Record → Stop** captures up to 60 simulated seconds of joint poses. Scrub the replay, save a JSON file, or press **Live** to return to the controller. Open a saved recording from the matching task. Playback interpolates joint configurations and runs forward kinematics. It does not reconstruct contact forces, actuator history or independent mocap poses.

## Bring your own robot

Use **Use this template** on GitHub, then edit [src/project.js](src/project.js). Export a single configuration for one scene, or `{ tasks: [first, second] }` with a unique `id` per scene. The first task opens by default. The viewer resolves scene XML, weights and recordings relative to `public/`. List additional files in `assets` relative to the XML.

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

Set `live` to a factory that takes `{ mj, model, data, weights }` and returns an initialized controller with `reset()` and `step()`. Each step advances one physics step. A project with both `recording` and `live` starts in replay mode. See [balance.js](src/balance.js) for the observation, action and disturbance code, or [push.js](src/push.js) for scripted control.

For small dense policies, set `weights: 'local/actor.json'` and use [compileMLP](src/policy.js). Each layer uses `weight[out][in]`, `bias` and a `linear`, `relu`, `elu` or `tanh` activation. Optional top-level `mean` and `std` vectors normalize inputs. Match the training code's observation order, normalization, scaling, clipping and control frequency. Check a few fixed observations against the training runtime before relying on a new policy.

### Change the line art

[ink.js](src/ink.js) renders color and region IDs into separate buffers. A screen-space pass compares eight neighbors and strokes region boundaries. In the project's `style` callback, use `region` to merge shapes, `stroke` to adjust brightness, `hidden` to omit collision proxies, and `profile` for a surface of revolution specified by radius–height pairs. [bowls.js](src/bowls.js) shows how the inner and outer walls share a rim.

The viewer supports rigid primitives and triangle meshes. It omits textures, transparency, tendons, flexible bodies, height fields and SDF geometry. World coordinates use meters with Z up.

### Check what you share

Git ignores `public/local/`. The production build copies only the declared task inputs, the icon and dependency notices from `public/`. The offline file also embeds the selected data. **Anyone receiving the build can read the included weights and recordings.** To show only a rollout, remove the live code and weights from the project configuration before building. A task URL or hidden navigation does not limit which configured assets are packaged.

## Reproduce the learned controllers

The optional [PPO trainer](tools/rl/README.md) uses PyTorch for learning and native MuJoCo for parallel rollouts. Run `npm run eval:push` to compare the exported actor with IK and a zero-output control in WebAssembly. No Python dependencies are needed for evaluation.

The catch and balance demos have separate supervised training scripts.

```sh
npm run train
npm test
```

Training uses deterministic samplers and Adam in Node.js. The command overwrites `catch.json` and `balance.json` only. The two small networks use separate supervised targets.

- [Catch training](tools/train_catch.js) samples projectile states and computes analytic landing labels at a height of 0.258 m. The network takes `[p, z, v_p, v_z]` for each horizontal axis and predicts that axis's landing coordinate. The mean absolute error was 5.22 mm on 5,000 fresh synthetic states. The [simulation tests](test/catch.test.js) also check that the ball stays in the catcher after each of the five preset throws and three manual drops.
- [Balance training](tools/train_balance.js) fits a bounded pole-placement controller on synthetic states. The network outputs a normalized motor command. The [simulation tests](test/balance.test.js) check recovery to within 1 cm and 0.01 rad after 2.5 simulated seconds across 32 initial states, plus impulse and drag recovery.

Both test suites include a control with the learned output layer zeroed. The checks cover these simulated fixtures. Extreme disturbances and late drops can still fail.

## Credits

The interactive presentation was inspired by [Sydekick Robotics](https://sydekickrobotics.com/blog/training-robots-for-the-factory-floor). RoboInk uses independently built scenes, renderer, controllers and training scripts. No Sydekick assets or weights are included. Runtime dependencies are [MuJoCo WASM](https://github.com/google-deepmind/mujoco/tree/main/wasm) and [Three.js](https://threejs.org/). Their notices are in [public/licenses](public/licenses).
