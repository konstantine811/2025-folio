"""Local worker for pose-guided inference with Forma's Python environment."""
import json
import os
import sys
from pathlib import Path

import numpy as np
import torch

# Compatibility with Forma's PyTorch build.
if not callable(getattr(torch.jit, "script", None)):
    torch.jit.script = lambda f=None, *a, **k: f if f else (lambda g: g)

from kimodo.constraints import FullBodyConstraintSet
from kimodo.model.load_model import load_model
from kimodo.tools import seed_everything
from poses import keyframes


class NoText(torch.nn.Module):
    """Empty prompts are masked out by Kimodo before the denoiser runs."""
    def forward(self, texts):
        if any(t.strip() for t in texts):
            raise ValueError("This worker only accepts pose constraints")
        return torch.zeros((len(texts), 1, 4096)), [1] * len(texts)


def progress(steps, **kwargs):
    for k, step in enumerate(steps):
        print("FORMA " + json.dumps({"progress": .14 + .8 * k / len(steps)}), flush=True)
        yield step


def generate(job):
    torch.set_num_threads(3)
    length = job["seconds"] * 30
    keys, poses, rotations = keyframes(Path(os.environ["PYTHONPATH"]), job["plan"], length)
    model = load_model("Kimodo-SOMA-RP-v1.2", device="cpu", text_encoder=NoText())
    constraint = FullBodyConstraintSet(model.skeleton, torch.tensor(keys),
                                       torch.from_numpy(poses).float(), torch.from_numpy(rotations).float())
    seed_everything(job["seed"])
    with torch.inference_mode():
        out = model("", length, num_samples=1, num_denoising_steps=40, constraint_lst=[constraint],
                    cfg_type="regular", cfg_weight=2., return_numpy=True,
                    post_processing=False, progress_bar=progress)
    np.savez(job["output"], **{k: out[k][0] for k in ("posed_joints", "global_rot_mats", "foot_contacts")})


if __name__ == "__main__":
    generate(json.loads(Path(sys.argv[1]).read_text()))
