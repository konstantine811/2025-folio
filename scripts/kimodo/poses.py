"""Sparse SOMA30 poses. Kimodo fills the intervals, Forma handles the target rig."""
from pathlib import Path

import numpy as np


def rotate(pose, pivot, joints, axis, angle):
    p, r = pose
    a = np.deg2rad(angle)
    x, y = (axis + 1) % 3, (axis + 2) % 3
    m = np.eye(3)
    m[x, x] = m[y, y] = np.cos(a)
    m[y, x], m[x, y] = np.sin(a), -np.sin(a)
    p[joints] = (p[joints] - p[pivot]) @ m.T + p[pivot]
    r[joints] = m @ r[joints]


def gesture(pose, name, side, phase):
    p, _ = pose
    if name == "squat":
        p[:22] += [0, -.35, -.14]
        for hip in (22, 26):
            p[hip] += [0, -.35, -.14]
            p[hip+1] += [0, -.12, .23]
        rotate(pose, 0, slice(1, 22), 0, 22)
    if name == "bow":
        rotate(pose, 0, slice(1, 22), 0, 40)
    if name == "nod":
        rotate(pose, 4, slice(4, 10), 0, 32 if phase == 1 else -9)
    if name == "look":
        angle = 1 if side == "left" else -1
        rotate(pose, 1, slice(1, 22), 1, angle * 24)
        rotate(pose, 4, slice(4, 10), 1, angle * 45)

    for arm, sign, label in [(11, 1, "left"), (17, -1, "right")]:
        if side not in ("both", label) and name != "squat":
            continue
        chain = slice(arm, arm + 5)
        if name == "wave":
            rotate(pose, arm, chain, 2, sign * 60)
            rotate(pose, arm, chain, 0, -35)
            rotate(pose, arm+1, slice(arm+1, arm+5), 2, sign * (98 + 23 * phase))
        elif name in ("lift", "spread"):
            rotate(pose, arm, chain, 2, sign * (143 if name == "lift" else 79))
        elif name in ("reach", "squat"):
            rotate(pose, arm, chain, 0, -78 if name == "reach" else -96)
    return pose


def keyframes(repo, plan, length):
    examples = Path(repo) / "kimodo/assets/demo/examples/kimodo-soma-rp"
    references = {}
    keys = {}

    def sample(example=3, index=0):
        if example not in references:
            with np.load(next(examples.glob(f"{example:02}_*/motion.npz"))) as f:
                references[example] = f["posed_joints"], f["global_rot_mats"]
        positions, rotations = references[example]
        p = positions[index].copy()
        p[:, [0, 2]] -= p[0, [0, 2]]
        return p, rotations[index].copy()

    origin = np.zeros(3)
    for i, action in enumerate(plan):
        name, side = action["name"], action["side"]

        def put(phase, pose, travel=0):
            t = round((length - 1) * (i + phase) / len(plan))
            pose[0][:] += origin + np.array([0, 0, travel])
            keys[t] = pose

        if name in ("walk", "run", "zombie", "jump", "dance", "pick"):
            # Select a handful of full-body keys, retaining their relative travel.
            ex, indices = {
                "walk": (2, [0, 9, 18, 27, 36, 45, 54]),
                "run": (1, [40, 46, 52, 58, 64]),
                "zombie": (8, [0, 18, 36, 54, 72]),
                "jump": (1, [61, 67, 77, 89, 100]),
                "dance": (6, [0, 15, 31, 46, 62, 78, 90]),
                "pick": (3, [48, 64, 79, 94, 109]),
            }[name]
            sample(ex)
            positions = references[ex][0]
            for index in indices:
                travel = positions[index, 0, 2] - positions[indices[0], 0, 2]
                put((index - indices[0]) / (indices[-1] - indices[0]), sample(ex, index), travel)
            origin[2] += travel
        elif name == "stop":
            put(.45, sample())
            put(1, sample(3, 14))
        else:
            if not i:
                put(0, sample())
            peaks = [(.27, -1), (.43, 1), (.58, -1), (.74, 1)] if name == "wave" else (
                [(.32, 1), (.67, -1)] if name == "nod" else [(.42, 1), (.68, 1)])
            for phase, value in peaks:
                put(phase, gesture(sample(), name, side, value))
            put(1, sample(3, 10))
    times = sorted(keys)
    return times, np.stack([keys[t][0] for t in times]), np.stack([keys[t][1] for t in times])
