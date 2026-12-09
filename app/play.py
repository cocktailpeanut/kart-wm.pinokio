"""Play the released Kart-WM models with CUDA, Apple Metal, or a CPU."""

import argparse
import gc
import json
import sys
from contextlib import nullcontext, suppress
from pathlib import Path

import numpy as np
import torch
from aiohttp import web
from diffusers import AutoencoderKL, AutoencoderTiny

# The launcher runs from the upstream checkout, which is not a Python package on PyPI.
sys.path.insert(0, str(Path.cwd()))
from game_wms.data import ClipDataset, LatentStats
from game_wms.encode import from_vae_output
from game_wms.model import build_model
from game_wms.sample import generate
from game_wms.tuxkart.game import Game as UpstreamGame, N_CONTEXT
from game_wms.mkds.karts import KARTS


def choose_device(requested):
    if requested != "auto":
        return torch.device(requested)
    if torch.cuda.is_available():
        return torch.device("cuda")
    if torch.backends.mps.is_available():
        return torch.device("mps")
    return torch.device("cpu")


def load_game(args, device):
    steps = args.steps or 2
    window = args.window or 4
    print(f"Loading Kart-WM on {device} ({window} frame window, {steps} denoising steps).", flush=True)
    game = Game(args.ckpt, args.data, args.vae, device, steps, window, args.start, getattr(args, "grid", None))
    game.restart()
    frame = game.step([0] * game.n_keys)  # Expose device errors before reporting readiness.
    if args.check:
        if frame.shape != (128, 128, 3) or frame.max() == frame.min():
            raise ValueError("The model did not generate a usable 128×128 RGB frame.")
        print(f"Generated a {frame.shape[1]}×{frame.shape[0]} RGB frame on {device}.", flush=True)
    return game


def start_game(args):
    device = choose_device(args.device)
    try:
        return load_game(args, device)
    except RuntimeError as error:
        # Restrict automatic retries to accelerator errors. A corrupt checkpoint needs
        # to surface its original error instead of reloading hundreds of MB on the CPU.
        message = str(error).lower()
        backend_errors = ("cuda", "cublas", "cudnn", "mps", "metal", "out of memory")
        if args.device != "auto" or device.type == "cpu" or not any(s in message for s in backend_errors):
            raise
        print(f"{device} initialization failed: {error}\nRetrying on CPU.", flush=True)
    # Leave the except block first so the traceback no longer retains GPU tensors.
    gc.collect()
    with suppress(RuntimeError):
        getattr(torch, device.type).empty_cache()
    return load_game(args, torch.device("cpu"))


class Game(UpstreamGame):
    def __init__(self, ckpt, data, vae, device, steps, window, start="anywhere", grid=None):
        self.device = device
        self.dtype = torch.float32
        if device.type == "mps" or device.type == "cuda":
            self.dtype = torch.float16
        if device.type == "cuda" and torch.cuda.is_bf16_supported():
            self.dtype = torch.bfloat16

        # Map the checkpoint and construct the network without a second set of weights.
        checkpoint = torch.load(ckpt, map_location="cpu", weights_only=True, mmap=True)
        shape = checkpoint["shape" if grid else "args"]
        with torch.device("meta"):
            self.model = build_model(shape["preset"], max_frames=shape["clip_len"],
                                     latent_size=shape.get("latent_size", 16),
                                     n_actions=shape.get("n_actions", 8),
                                     n_karts=shape.get("n_karts", 0))
        self.model.load_state_dict(checkpoint["ema"], assign=True)
        self.model.to(device=device, dtype=self.dtype).eval()
        self.ckpt_step = checkpoint["step"]
        del checkpoint

        decoder_class = json.loads((Path(vae) / "config.json").read_text())["_class_name"]
        decoders = {"AutoencoderKL": AutoencoderKL, "AutoencoderTiny": AutoencoderTiny}
        self.tiny = decoder_class == "AutoencoderTiny"
        self.vae = decoders[decoder_class].from_pretrained(vae, torch_dtype=self.dtype, local_files_only=True)
        del self.vae.encoder  # Gameplay only decodes latents.
        self.vae.to(device).eval()
        self.grid_frames = None
        self.kart_index = None
        if grid:
            stats = LatentStats(data / "stats.json")
            starts = torch.load(data / "starts.pt", map_location="cpu", weights_only=True)
            self.grid_frames = starts[grid].to(device, torch.float32)
            self.n_keys = int(shape["n_actions"])
            if shape.get("n_karts"):
                self.kart_index = torch.tensor([KARTS.index(grid.split(".")[1])], device=device)
        else:
            stats = LatentStats(shape["stats"]) if shape.get("stats") else None
            self.val = ClipDataset(data, "val", clip_len=N_CONTEXT + 1, stats=stats)
            stats = self.val.stats
            self.n_keys = self.val.actions.shape[-1]
            self.starts = self.find_starts(data, start)
            if not len(self.starts):
                raise ValueError("No suitable starting frames in the validation data.")
            self.rng = np.random.default_rng()
        self.mean = stats.mean.to(device)
        self.std = stats.std.to(device)
        self.steps, self.guidance = steps, 1.0
        self.window = min(window, self.model.max_frames)

    def decode(self, latent):
        z = latent.float() * self.std + self.mean
        if self.tiny:
            # TAEF1 takes FLUX pipeline latents. Kart-WM stores raw VAE posterior means.
            z = (z - 0.1159) * 0.3611
        return from_vae_output(self.vae.decode(z.to(self.dtype)).sample)[0]

    @torch.inference_mode()
    def restart(self):
        if self.grid_frames is not None:
            self.frames = self.grid_frames[-(self.window - 1):].unsqueeze(0)
            self.keys = self.frames.new_zeros(1, self.frames.shape[1], self.n_keys)
            return self.decode(self.frames[:, -1])
        s = int(self.rng.choice(self.starts)) + N_CONTEXT
        first = s - self.window + 1
        latent = torch.from_numpy(self.val.latents[first:s].astype(np.float32)).to(self.device)
        self.frames = ((latent - self.mean) / self.std).unsqueeze(0)
        actions = self.val.actions[first - 1:s - 1].astype(np.float32)
        self.keys = torch.from_numpy(actions).to(self.device).unsqueeze(0)
        return self.decode(self.frames[:, -1])

    @torch.inference_mode()
    def step(self, held):
        new_keys = self.keys.new_tensor(held).view(1, 1, self.n_keys)
        actions = torch.cat((self.keys, new_keys), dim=1)
        precision = nullcontext() if self.device.type == "cpu" else torch.autocast(self.device.type, self.dtype)
        with precision:
            # Upstream prefill computes each past frame's keys/values once per generated frame.
            frames = generate(self.model, self.frames, actions, 1, steps=self.steps,
                              window=self.window, guidance=self.guidance, cache=True, kart=self.kart_index)
        self.frames, self.keys = frames[:, 1:], actions[:, 1:]
        return self.decode(frames[:, -1])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ckpt", required=True, type=Path)
    parser.add_argument("--data", required=True, type=Path)
    parser.add_argument("--vae", required=True, type=Path)
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--device", choices=["auto", "cuda", "mps", "cpu"], default="auto")
    parser.add_argument("--steps", type=int, choices=range(1, 21))
    parser.add_argument("--window", type=int, choices=range(2, N_CONTEXT + 2))
    parser.add_argument("--start", choices=["anywhere", "line"], default="anywhere")
    parser.add_argument("--check", action="store_true", help="generate one frame and exit")
    args = parser.parse_args()

    if args.check:
        start_game(args)
        return
    from player_ui import create_app
    app = create_app(args, start_game)
    web.run_app(app, host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
