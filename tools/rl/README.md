# Train PPO policies for RoboInk

[Balance on the bridge](https://ralphfh.github.io/roboink/#bridge) · [Train the shoulder](#bridge-balance) · [Try puck pushing](https://ralphfh.github.io/roboink/?task=push&policy=ppo) · [Return to the gallery](../../README.md)

Both demos run the exported actors locally in the browser. Python is only used for training. Choose a task after setting up the shared environment.

## Setup

Run the following from the repository root with Python 3.12. Install a CUDA build of PyTorch suited to your driver in the virtual environment. The [PyTorch installer](https://pytorch.org/get-started/locally/) provides the matching command.

```sh
python3.12 -m venv .venv
source .venv/bin/activate
# Install the CUDA build of PyTorch here, then install the remaining dependencies.
python -m pip install -r tools/rl/requirements.txt
python -c 'import torch; assert torch.cuda.is_available(), "Check your PyTorch CUDA installation"'
```

## Bridge balance

Use this command to reproduce the training configuration for the shipped [actor](../../public/bridge-ppo.json). On a shared host, select an allocated GPU with `CUDA_VISIBLE_DEVICES`. Native MuJoCo runs the physics on CPU workers. PyTorch runs inference and PPO optimization on the selected device.

```sh
python tools/rl/train.py --task pole --device cuda --seed 42 --updates 180 \
  --envs 192 --horizon 64 --threads 6 --minibatch 2048 --out runs/pole
npm ci
npm run eval:bridge -- --weights runs/pole/initial.json
npm run eval:bridge -- --weights runs/pole/actor.json
```

[The training scene](pole_env.py) extracts the same shoulder, pole and motor from [bridge.xml](../../public/bridge.xml) and places them on a 12 kg sliding base. Trials randomize the initial angles, speeds, sinusoidal forces and short gusts. A linearization of the upright dynamics supplies an LQR gain for the initial slope of a bias-free 4 → 32 → 1 tanh network. PPO then optimizes balance, angular speed and effort over 2,211,840 decisions. Episodes last up to 3 s and terminate early for excessive tilt. The gait and bridge are introduced at evaluation.

[The web controller](../../src/bridge_ppo.js) reads world-frame arm angle, pole angle and their respective rates. It divides the inputs by [0.32, 0.16, 2, 1] in radians and radians per second. Every five 2 ms physics ticks it applies 10 × tanh(actor output) N·m to the shoulder. A separate IK controller moves the legs. Switching to **Classic** restarts the same scene with analytic arm feedback at 500 Hz.

### Full-scene check

`npm run eval:bridge` runs the shipped weights in MuJoCo WASM. Each of ten 20 s trials applies a 93 N·m bridge torque for 136 ms every 4 s, starting at a different phase. The sign opposes the current deck tilt. A pass requires a full out-and-back crossing and no failure through the end. A pole tilt over 1 rad or body height below 0.3 m ends a trial.

| Shoulder controller | Passed | One-way crossings | RMS tilt | Peak tilt |
| --- | ---: | ---: | ---: | ---: |
| LQR-initialized network before PPO | 9 / 10 | 29 | 3.82° | 57.32° |
| PPO, 100 Hz | 10 / 10 | 30 | 1.87° | 15.76° |
| Classic feedback, 500 Hz | 10 / 10 | 30 | 2.34° | 9.51° |
| Zero torque | 0 / 10 | 0 | 19.29° | 57.74° |

Angles include all simulated samples up to termination. The phases are deterministic and the leg gait is shared. These results cover the planar chassis and this disturbance schedule. To try a new model, copy its evaluated `actor.json` to `public/bridge-ppo.json` and run `npm test` and `npm run standalone`.

## Puck pushing

Drag the puck or click a new target. Use the **IK / PPO** switch to repeat the selected target from the original start.

```sh
python tools/rl/train.py --device cuda --seed 42 --out runs/push
```

The default run uses 128 environments, 8 CPU workers, 48 decisions per rollout and 120 updates. Change these with `--envs`, `--threads`, `--horizon` and `--updates`. On a shared host, set `CUDA_VISIBLE_DEVICES` to the GPU allocated to you. The trainer reports an error if CUDA is unavailable. To check the pipeline on a CPU, run a small separate experiment.

```sh
python tools/rl/train.py --device cpu --envs 8 --threads 2 --horizon 12 \
  --minibatch 48 --updates 2 --out runs/smoke
```

This short check only exercises the code path. Use a full run to train a controller. A fixed seed reproduces the sampling procedure. Numerical results can vary between installations.

The trainer periodically replaces `actor.json` in the output directory. Evaluate the final candidate in the same MuJoCo WASM runtime as the viewer before changing the gallery.

```sh
npm ci
npm run eval:push -- --weights runs/push/actor.json --seed 20261218 --trials 128
```

To use the candidate, replace the checked-in actor, run the tests and rebuild.

```sh
cp runs/push/actor.json public/push-ppo.json
npm test
npm run standalone
```

Open `portable/RoboInk.html`, choose **Puck push** and toggle **PPO**. The output directory `runs/` is ignored by Git. Only the selected actor in `public/` is part of the viewer.

## What the policy controls

The [environment](push_env.py) runs CPU-parallel MuJoCo rollouts using the same [push.xml](../../public/push.xml) as the viewer. PyTorch runs the actor, critic, sampling, advantage calculation and PPO updates on the requested device. Physics runs at 500 Hz. Each action lasts 20 steps, giving 25 decisions per simulated second.

- **Scope.** Training starts with the stylus behind the puck. At deployment, [the shared controller](../../src/push.js) uses scripted inverse kinematics for approach, lift and recovery after a drag or lost contact. During pushing, the [actor](../../src/push_ppo.js) changes joint references directly. The original IK controller remains available for comparison.
- **Observations.** The eight inputs are goal direction (2), error relative to the desired contact offset (2), puck velocity (2), clipped goal distance (1) and normalized reach (1). Each two-component vector is in tangential then radial order relative to the commanded base angle. The contact error uses the commanded tip position and a 74 mm offset, the sum of the puck and tip radii.
- **Actions.** The actor is an 8 → 64 → 64 → 2 MLP with tanh hidden layers. Its two means are squashed with tanh and scaled to increments of 0.021 rad for pan and −0.015 rad for the half-angle. The shoulder, elbow and wrist share this half-angle to keep the stylus upright. References ramp over the 20 substeps.
- **Learning.** The policy learns from contact rollouts without demonstration labels. Reward favors progress to the target and alignment behind the puck. Penalties cover excessive motion, lost contact, time and high speed near the goal. Training episodes end at 13 mm from the goal, at over 58 mm of contact error, or after 110 decisions. The trainer uses clipped PPO (0.2), GAE (γ = 0.98, λ = 0.95), four epochs per update, and Gaussian exploration with a scheduled standard deviation. The browser uses the deterministic mean and omits the critic.

## Evaluate the shipped policy

```sh
npm run eval:push -- --seed 20261218 --trials 128
```

The [evaluator](../eval_push.mjs) gives all controllers the same 128 targets from the standard start, excluding targets closer than 9 cm. Each trial allows 8 simulated seconds for the complete maneuver, including approach, lift and puck settling. Add `--details` for per-target results.

| Controller | Successes | Mean time on success | Mean final error, all trials |
| --- | ---: | ---: | ---: |
| Scripted IK | 128 / 128 | 3.25 s | 9.95 mm |
| PPO contact + scripted setup | 128 / 128 | 2.41 s | 6.93 mm |
| Zeroed PPO output | 0 / 128 | — | 308.53 mm |

These numbers describe this scene, start, target sample and controller settings. The two modes use different motion limits and contact heights. Their time difference cannot be attributed to learning alone. Manual disturbance recovery is tested separately in [the browser-runtime tests](../../test/push_ppo.test.js).
