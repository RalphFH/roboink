"""Train PPO for puck contact or boom stabilization. See tools/rl/README.md for usage."""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.distributions import Normal

import pole_env
import push_env
from push_env import ROOT


def mlp(outputs, inputs=8):
    net = nn.Sequential(nn.Linear(inputs, 64), nn.Tanh(), nn.Linear(64, 64),
                        nn.Tanh(), nn.Linear(64, outputs))
    for layer in net[::2]:
        nn.init.orthogonal_(layer.weight, np.sqrt(2))
        nn.init.zeros_(layer.bias)
    nn.init.orthogonal_(net[-1].weight, .01 if outputs == 2 else 1.)
    return net


def pole_actor(model):
    # Bias-free odd policy. Initialize its slope near zero to an LQR gain.
    gain = torch.as_tensor(pole_env.linear_feedback(model), dtype=torch.float32)
    print("Initial normalized feedback", gain.tolist())
    net = nn.Sequential(nn.Linear(4, 32, bias=False), nn.Tanh(), nn.Linear(32, 1, bias=False))
    with torch.no_grad():
        delta = torch.randn(16, 4) * .12
        net[0].weight.copy_(gain / 2 + torch.cat((delta, -delta)))
        net[-1].weight.fill_(2 / 32)
    return net


def export(actor, step, args, filename="actor.json"):
    # Export only deterministic means. Action squashing happens in the controller.
    layers = []
    for m in actor[::2]:
        bias = m.bias.detach().cpu().tolist() if m.bias is not None else [0.] * m.out_features
        layers.append(dict(weight=m.weight.detach().cpu().tolist(), bias=bias,
                           activation="linear" if m is actor[-1] else "tanh"))
    task = pole_env if args.task == "pole" else push_env
    spec = dict(task=task.SPEC, stride=task.STRIDE, seed=args.seed, steps=step, layers=layers)
    if args.task == "pole":
        spec.update(std=pole_env.STD.tolist(), torque=pole_env.TORQUE)
    path = args.out / filename
    path.with_suffix(".tmp").write_text(json.dumps(spec, allow_nan=False, separators=(",", ":")) + "\n")
    path.with_suffix(".tmp").replace(path)


def train(args):
    device = torch.device(args.device)
    if device.type == "cuda" and not torch.cuda.is_available():
        raise RuntimeError("No CUDA device. Check the PyTorch build or use --device cpu.")
    torch.set_num_threads(1)
    torch.manual_seed(args.seed)
    print("Training on", torch.cuda.get_device_name(device) if device.type == "cuda" else device,
          "with", args.envs, "MuJoCo environments on", args.threads, "CPU threads", flush=True)
    args.out.mkdir(parents=True, exist_ok=True)
    pole = args.task == "pole"
    env = (pole_env.Pole if pole else push_env.Push)(args.envs, args.threads, args.seed)
    actor = (pole_actor(env.model) if pole else mlp(2)).to(device)
    if pole:
        export(actor, 0, args, "initial.json")
    critic = mlp(1, 4 if pole else 8).to(device)
    params = [*actor.parameters(), *critic.parameters()]
    optimizer = torch.optim.Adam(params, lr=.002, eps=1e-5)
    batch = args.horizon * args.envs
    started = time.monotonic()
    tensor = lambda x: torch.as_tensor(x, device=device, dtype=torch.float32)
    for update in range(args.updates):
        ratio = update / max(args.updates - 1, 1)
        # Fixed rollout exploration per update, annealed toward deployment.
        std = (.075 - .06 * ratio) if pole else (.50 - .38 * ratio)
        optimizer.param_groups[0]["lr"] = (.00055 if pole else .0015) * (1 - .90 * ratio)
        with torch.no_grad():
            history = []
            successes = episodes = 0
            for _ in range(args.horizon):
                x = tensor(env.observe()[0])
                dist = Normal(actor(x), std, validate_args=False)
                action = dist.sample()
                reward, done, hit = env.step(action.cpu().numpy())
                history.append((x, action, dist.log_prob(action).sum(-1), critic(x).squeeze(-1),
                                tensor(reward), tensor(~done)))
                successes += int(hit.sum())
                episodes += int(done.sum())
            obs, actions, old_logp, value, rewards, mask = map(torch.stack, zip(*history))
            next_value = critic(tensor(env.observe()[0])).squeeze(-1)
            adv = torch.empty_like(rewards)
            gae = 0
            for t in reversed(range(args.horizon)):
                delta = rewards[t] + .98 * mask[t] * next_value - value[t]
                gae = delta + .98 * .95 * mask[t] * gae
                adv[t] = gae
                next_value = value[t]
            returns = (adv + value).flatten()
            adv = ((adv - adv.mean()) / (adv.std(unbiased=False) + 1e-8)).flatten()
            obs, actions, old_logp = obs.flatten(0, 1), actions.flatten(0, 1), old_logp.flatten()

        for _ in range(4):
            for ix in torch.randperm(batch, device=device).split(args.minibatch):
                dist = Normal(actor(obs[ix]), std, validate_args=False)
                logp = dist.log_prob(actions[ix]).sum(-1)
                weight = torch.exp(logp - old_logp[ix])
                surrogate = torch.minimum(weight * adv[ix], weight.clamp(.8, 1.2) * adv[ix])
                loss = -surrogate.mean() + .5 * (critic(obs[ix]).squeeze(-1) - returns[ix]).square().mean()
                optimizer.zero_grad(set_to_none=True)
                loss.backward()
                nn.utils.clip_grad_norm_(params, .8, error_if_nonfinite=True)
                optimizer.step()
        if update == 0 or (update + 1) % 10 == 0 or update + 1 == args.updates:
            step = batch * (update + 1)
            print(f"update {update+1} steps {step} reward {rewards.mean().item():.3f} "
                  f"train successes {successes}/{episodes} seconds {time.monotonic()-started:.1f}", flush=True)
            export(actor, step, args)
    env.pool.close()


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--task", choices=["push", "pole"], default="push")
    p.add_argument("--device", default="cuda")
    p.add_argument("--seed", type=int, default=42)
    p.add_argument("--updates", type=int, default=120)
    p.add_argument("--envs", type=int, default=128)
    p.add_argument("--threads", type=int, default=8)
    p.add_argument("--horizon", type=int, default=48)
    p.add_argument("--minibatch", type=int, default=1024)
    p.add_argument("--out", type=Path)
    args = p.parse_args()
    if min(args.updates, args.envs, args.threads, args.horizon, args.minibatch) < 1:
        p.error("Training counts must be positive")
    args.out = args.out or ROOT / "runs" / args.task
    train(args)
