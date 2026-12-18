"""Batched puck contact episodes using the web demo's MJCF and native MuJoCo."""
from pathlib import Path

import mujoco as mj
import numpy as np
from mujoco import rollout


ROOT = Path(__file__).resolve().parents[2]
STRIDE = 20  # 25 Hz decisions at 500 Hz physics
TILT = -0.030
BASE = np.array([0.36, 0.32])
LENGTH = 1.12 * np.cos(TILT)
LOW, HIGH = [-0.40, -0.235], [0.30, 0.05]
SPEC = "roboink/puck-contact-v1"


def joints(coords):
    """Couple the last three joints to keep the stylus vertical near the table."""
    pan, half = coords.T
    return np.stack([pan, half + TILT, -2 * half, half - TILT], axis=-1)


def features(coords, puck, velocity, goal):
    """Ego frame of the two servo targets. Matched by src/push_ppo.js."""
    pan, half = coords.T
    r = LENGTH * np.cos(half)
    axis = np.stack([np.cos(pan), np.sin(pan)], axis=1)
    tip = BASE + r[:, None] * axis
    delta = goal - puck
    distance = np.linalg.norm(delta, axis=1)
    direction = delta / np.maximum(1e-8, distance[:, None])
    error = (puck - tip) - 0.074 * direction

    def radial(vec):
        return np.sum(vec * axis, axis=1)

    def tangential(vec):
        return vec[:, 1] * axis[:, 0] - vec[:, 0] * axis[:, 1]

    obs = np.stack([tangential(direction), radial(direction),
                    tangential(error) / .04, radial(error) / .04,
                    tangential(velocity) / .3, radial(velocity) / .3,
                    np.minimum(1., distance / .12), (r - .6) / .4], axis=1)
    return obs.astype(np.float32), distance, np.linalg.norm(error, axis=1)


class Push:
    """Each decision ramps two joint increments over 20 contact simulation steps."""

    def __init__(self, count, threads, seed):
        self.model = mj.MjModel.from_xml_path(str(ROOT / "public/push.xml"))
        if (self.model.nq, self.model.nv, self.model.nu, self.model.opt.timestep) != (8, 8, 4, .002):
            raise ValueError("Expected the original push.xml")
        self.data = [mj.MjData(self.model) for _ in range(threads)]
        self.pool = rollout.Rollout(nthread=threads)
        self.rng = np.random.default_rng(seed)
        self.state = np.zeros((count, 17))  # mjSTATE_FULLPHYSICS = time, qpos, qvel
        self.goal = np.empty((count, 2))
        self.coords = np.empty((count, 2))
        self.ticks = np.zeros(count, dtype=int)
        self.ramp = np.arange(1, STRIDE + 1)[None, :, None] / STRIDE
        self.reset(np.ones(count, dtype=bool))

    def reset(self, mask):
        # Initialize after the approach. Only resets place the puck or use IK.
        n = int(mask.sum())
        if not n:
            return
        puck = self.rng.uniform(LOW, HIGH, (n, 2))
        goal = self.rng.uniform(LOW, HIGH, (n, 2))
        while True:
            d = np.linalg.norm(goal - puck, axis=1)
            near = d < .06
            if not near.any():
                break
            goal[near] = self.rng.uniform(LOW, HIGH, (near.sum(), 2))
        direction = (goal - puck) / d[:, None]
        rel = puck - BASE - direction * self.rng.uniform(.078, .115, (n, 1))
        rel += self.rng.uniform(-.005, .005, (n, 2))
        coords = np.stack([np.arctan2(rel[:, 1], rel[:, 0]),
                           np.arccos(np.linalg.norm(rel, axis=1) / LENGTH)], axis=1)
        self.coords[mask] = coords
        self.goal[mask] = goal
        self.ticks[mask] = 0
        self.state[mask] = 0
        self.state[mask, 1:5] = joints(coords)
        self.state[mask, 5:7] = puck

    def observe(self):
        return features(self.coords, self.state[:, 5:7], self.state[:, 13:15], self.goal)

    def step(self, raw):
        _, before, gap = self.observe()
        start = joints(self.coords)
        self.coords = np.clip(self.coords + [.021, -.015] * np.tanh(raw),
                              [-3.10, .30], [-.20, 1.43])
        controls = start[:, None] + self.ramp * (joints(self.coords) - start)[:, None]
        states, _ = self.pool.rollout(self.model, self.data, self.state, controls)
        self.state[:] = states[:, -1]
        self.ticks += 1
        _, after, error = self.observe()
        speed = np.linalg.norm(self.state[:, 13:15], axis=1)
        success = after < .013
        lost = error > .058
        done = success | lost | (self.ticks >= 110)
        # Only physical state feedback. No imitation targets or expert actions.
        reward = (95 * (before - after) + 48 * (gap - error)
                  - 5 * error - .04 - .008 * np.square(np.tanh(raw)).sum(axis=1)
                  + 4 * success - 1.5 * (lost & ~success)
                  - .7 * np.maximum(0, speed - .22) * (after < .045))
        self.reset(done)
        return reward.astype(np.float32), done, success
