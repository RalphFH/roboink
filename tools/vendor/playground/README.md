# Unitree walking demos

This folder reproduces the two pretrained policy exports used by [the live controller](../../../src/walk.js). No model is downloaded while playing.

- [MuJoCo Playground](https://github.com/google-deepmind/mujoco_playground/tree/ed49b250021e827ef1bb296e66df6b1e80b2794f/rss2025/mujoco_playground/experimental/sim2sim) supplies the original Go1 and G1 joystick ONNX actors and inference conventions. We use its [locomotion MJCF](https://github.com/google-deepmind/mujoco_playground/tree/ed49b250021e827ef1bb296e66df6b1e80b2794f/rss2025/mujoco_playground/_src/locomotion) and reset poses. [Apache 2.0](../../../public/licenses/playground.txt)
- [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie/tree/c78175e250ba36b0c131b8886bdce64eb77bb22a) supplies Unitree's [Go1](../../../public/licenses/go1.txt) and [G1](../../../public/licenses/g1.txt) meshes under BSD-3-Clause. Only visual meshes are decimated. The generator drops duplicate visual geoms, repacks paths and replaces terrain. Joint, mass, actuator and IMU parameters come from the Playground XMLs.

Go1 uses 48 inputs and 12 outputs, G1 uses 103 and 29. Both use SiLU hidden layers of width 512, 256 and 128. The builder exports the observation normalization and deterministic tanh action branch as JSON with packed float32 matrices. The policy produces offsets relative to the starting joint configuration at 50 Hz. MuJoCo steps at 250 Hz for Go1 and 500 Hz for G1. The [browser runtime tests](../../../test/walk.test.js) check outputs against three ONNX Runtime reference vectors per network.

A separate waypoint rule provides body-frame velocity commands. Steering in First touch uses the current ball position. Only contact and external forces move the free ball. The walking models use foot contacts for the ground. First touch also enables ball contact against existing leg and trunk collision geometry. A run stops on excessive tilt or a low root height, so the simulator does not model a full fall. Footprints come from sampled MuJoCo contacts. The orange arrow indicates the direction of the applied perturbation and lingers briefly for visibility.

## Rebuild from pinned checkouts

Use Python 3.12. Set PLAYGROUND and MENAGERIE to the checkouts linked above. The checked-in scenes and weights suffice to run the site and tests.

```sh
python3 -m pip install numpy==2.5.5 onnx==1.23.2 onnxruntime==1.32.0 trimesh==5.2.5 fast-simplification==0.2.0
python3 tools/vendor/playground/build.py "$PLAYGROUND/rss2025/mujoco_playground" "$MENAGERIE"
git diff -- tools/vendor/playground/SHA256SUMS
npm test
npm run eval:walk
```

The source hashes cover the two models, keyframes, ONNX checkpoints, meshes and Unitree licenses. No training runs are needed. Timing sweeps vary the instant of one impulse. They do not measure arbitrary changes in object properties, terrain or hardware.
