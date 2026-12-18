"""Balance the bridge pendulum while its base accelerates, without gait training."""
from pathlib import Path
import xml.etree.ElementTree as ET

import mujoco as mj
import numpy as np
from mujoco import rollout

ROOT = Path(__file__).resolve().parents[2]
SPEC = "roboink/boom-balance-v1"
STRIDE = 5
TORQUE = 10.
STD = np.array([.32, .16, 2., 1.])


def training_model():
    # Keep the exact two-link system and motor. A sliding 12 kg base with
    # exogenous forcing approximates the surge of a walking quadruped.
    scene = ET.parse(ROOT / "public/bridge.xml")
    root = ET.fromstring("""
    <mujoco>
      <compiler angle="radian"/>
      <option timestep=".002" integrator="implicitfast"/>
      <default><geom contype="0" conaffinity="0"/></default>
      <worldbody>
        <body name="sled">
          <joint name="surge" type="slide" axis="1 0 0"/>
          <inertial mass="12" pos="0 0 0" diaginertia=".5 .5 .5"/>
        </body>
      </worldbody>
      <actuator><motor joint="surge"/></actuator>
    </mujoco>
    """)
    root.find("worldbody/body").append(scene.find(".//body[@name='boom']"))
    root.find("actuator").append(scene.find("actuator/motor[@name='balance']"))
    return mj.MjModel.from_xml_string(ET.tostring(root, encoding="unicode"))


def features(state):
    # World-frame boom/pole angles and rates. Base translation drops out.
    _, _, arm, lean, _, vel, spin = state.T
    return np.stack((arm, arm + lean, vel, vel + spin), axis=1) / STD


def linear_feedback(model):
    """Warm start from discrete LQR at the upright equilibrium."""
    jac = []
    for a, p, v, w, u in np.eye(5) * 1.e-5:
        data = mj.MjData(model)
        a, p, v, w = STD * [a, p, v, w]
        data.qpos[1:] = a, p - a
        data.qvel[1:] = v, w - v
        data.ctrl[1] = u * TORQUE
        mj.mj_step(model, data, nstep=STRIDE)
        jac.append(features(np.r_[data.time, data.qpos, data.qvel][None])[0] / 1.e-5)
    a, b = np.array(jac[:4]).T, np.array(jac[4:])
    q = np.diag([.6, 1., .04, .02])
    cost = q
    for _ in range(600):
        gain = -(b @ cost @ a) / (1. + b @ cost @ b.T)
        cost = q + a.T @ cost @ (a + b.T @ gain)
    return gain[0]


class Pole:
    """Random lean, rates, stride phase, surge amplitude and gusts."""

    def __init__(self, count, threads, seed):
        self.model = training_model()
        self.data = [mj.MjData(self.model) for _ in range(threads)]
        self.pool = rollout.Rollout(nthread=threads)
        self.rng = np.random.default_rng(seed)
        self.state = np.zeros((count, 7))
        self.control = np.zeros((count, STRIDE, 2))
        self.surge = np.zeros((count, 3))
        self.ticks = np.zeros(count, dtype=int)
        self.reset(np.ones(count, dtype=bool))

    def reset(self, mask):
        n = int(mask.sum())
        if not n:
            return
        a, p, v, w = self.rng.uniform(-1, 1, (n, 4)).T * np.array([[.15], [.095], [.5], [.35]])
        self.state[mask] = 0
        self.state[mask, 2:4] = np.stack((a, p - a), axis=1)
        self.state[mask, 5:] = np.stack((v, w - v), axis=1)
        self.surge[mask] = self.rng.uniform([0, 11, 0], [36, 32, 2*np.pi], (n, 3))
        self.ticks[mask] = 0

    def observe(self):
        return (features(self.state).astype(np.float32),)

    def step(self, raw):
        amp, omega, phase = self.surge.T
        force = amp * np.sin(omega * self.state[:, 0] + phase)
        gust = self.rng.random(len(force)) < .018
        force[gust] += self.rng.uniform(-165, 165, gust.sum())
        u = np.tanh(raw)
        self.control[:, :, 0] = force[:, None]
        self.control[:, :, 1] = TORQUE * u
        states, _ = self.pool.rollout(self.model, self.data, self.state, self.control)
        self.state[:] = states[:, -1]
        self.ticks += 1
        a, p, v, w = features(self.state).T
        lost = (np.abs(p) > 3.) | (np.abs(a) > 2.8)
        cost = .6*a*a + p*p + .04*v*v + .02*w*w + u[:, 0]**2
        reward = .1 - .3 * cost - 3. * lost
        done = lost | (self.ticks >= 300)
        self.reset(done)
        return reward.astype(np.float32), done, done & ~lost
