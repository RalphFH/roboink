"""Convert a uniformly sampled MuJoCo trajectory to RoboInk JSON.

Requires NumPy. Save data.qpos.copy() for each sample, with columns in the
original model's joint order. The sampling rate may differ from the physics Hz.
For example, recording at every tenth 2 ms physics step gives 50 fps.

    python tools/export_rollout.py poses.npy public/run.json --fps 50
    python tools/export_rollout.py poses.npz public/run.json

An NPZ must contain "qpos" and can provide the scalar "fps". A command-line
rate overrides the saved rate. Shape is [frames, model.nq], MuJoCo wxyz order
for quaternions. Velocities, controls, contacts and mocap poses are not exported.
"""

import argparse
import json
from pathlib import Path

import numpy as np


def convert(source, destination, fps):
    if destination.resolve() == source.resolve() or destination.suffix.lower() != ".json":
        raise ValueError("choose a separate .json file for the output")
    loaded = np.load(source, allow_pickle=False)
    if isinstance(loaded, np.lib.npyio.NpzFile):
        with loaded as archive:
            qpos = archive["qpos"]
            if fps is None and "fps" in archive:
                fps = float(archive["fps"].item())
    else:
        qpos = loaded
    if fps is None or not np.isfinite(fps) or fps <= 0:
        raise ValueError("supply a positive sampling rate via --fps or the NPZ fps field")
    if qpos.ndim != 2 or qpos.shape[0] == 0 or qpos.dtype.kind not in "fiu":
        raise ValueError("qpos must be a real numeric array of shape [frames, model.nq]")
    qpos = np.asarray(qpos, dtype=np.float64)
    if not np.isfinite(qpos).all():
        raise ValueError("qpos contains NaN or infinity")
    with destination.open("w", encoding="utf-8") as out:
        # Write one row at a time to avoid materializing a second full rollout.
        out.write('{"fps":' + json.dumps(fps) + ',"qpos":[')
        for i, row in enumerate(qpos):
            if i:
                out.write(",")
            json.dump(row.tolist(), out, separators=(",", ":"), allow_nan=False)
        out.write("]}\n")
    print(f"Wrote {qpos.shape[0]} frames × {qpos.shape[1]} coordinates at {fps:g} fps to {destination}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--fps", type=float)
    args = parser.parse_args()
    try:
        convert(args.input, args.output, args.fps)
    except (OSError, ValueError, TypeError, KeyError, EOFError) as exc:
        parser.error(str(exc))
