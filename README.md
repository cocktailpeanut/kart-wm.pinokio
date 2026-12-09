# Kart-WM for Pinokio

[![Kart-WM gameplay preview](media/kart-preview.webp)](media/kart-cropped.mp4)

[Watch the full 32-second clip with sound](media/kart-cropped.mp4)

[![Install with Pinokio](https://badges.pinokio.co/install.svg)](https://pinokio.co/resolve?url=https://github.com/cocktailpeanut/kart-wm.pinokio)

Play SuperTuxKart Lighthouse and four Mario Kart DS courses in one local browser player. A world model generates each frame from the preceding frames and your controls. The released models include encoded starting frames, so you can race without a ROM. [Kart-WM](https://github.com/aliabbaspanju/kart-wm) · [Released models](https://huggingface.co/alipanju/kart-wm)

## Install and play

1. Select **Install** in Pinokio. Installation sets up PyTorch, downloads the Lighthouse model and starting drives, and generates a test frame.
2. Select **Start** to open the player. In **Race setup**, choose a game, course, model, kart and quality. **Start race** applies the settings. You can change them on the same page between races.
3. For Mario Kart DS, **Download and race** fetches the selected model (about 260 MB) on first use. All four courses have a Mario-only model. Yoshi Falls and Moo Moo Farm also have 16-kart variants, including one download that serves both courses. Cached models and decoders work offline.
4. Hold **↑** to accelerate, use **← / →** to steer, and press **Space** to drift. **N** activates SuperTuxKart nitro and **X** uses a Mario Kart DS item. Backspace restarts the race. **R** records video on compatible browsers and **M** toggles the race music. Touch controls appear on touchscreens.

| Quality | Decoder | SuperTuxKart frame window | Mario Kart DS frame window | Denoising steps |
| --- | --- | ---: | ---: | ---: |
| Fast | TAEF1 | 4 | 16 | 2 |
| Balanced | TAEF1 | 8 | 16 | 3 |
| Original decoder | FLUX | 16 | 16 | 5 |

The original decoder downloads about 168 MB once. If prompted for access, accept the model terms, then enter a Hugging Face read token in Race setup. A cached decoder works without credentials. During a race you can adjust steps and guidance beneath the picture. [FLUX decoder access](https://huggingface.co/black-forest-labs/FLUX.1-schnell)

**Update** pulls the launcher if it tracks a Git remote, pulls Kart-WM, refreshes the installed dependencies and rechecks inference. **Reset** removes the downloaded checkout, its environment, models and anything you added under `app/kart-wm/`. Choose **Install** to rebuild it.

## Hardware

| Machine | Inference |
| --- | --- |
| Apple Silicon Mac | Native PyTorch Metal (MPS) with FP16 weights. The fastest setup uses a native ARM64 build of Pinokio. |
| Intel Mac | CPU PyTorch from conda-forge. |
| Windows or Linux with NVIDIA graphics | The installer selects a PyTorch build for the driver. The player uses CUDA with BF16 where supported and FP16 otherwise. |
| Windows or Linux without CUDA | CPU inference in FP32. Speed depends on the processor. |

Real-frame tests passed on Apple Silicon (Metal and CPU), an Intel macOS Python environment under Rosetta, and a Linux ARM64 CPU guest. Dependency resolution also passed for Windows x64, Windows ARM64, and Linux x64. Native Windows gameplay and NVIDIA GPU inference still need hardware verification.

The player memory-maps the checkpoint and starting drives, loads the renderer's decoder, and reuses attention calculations across denoising steps. With automatic device selection, an accelerator error during warm-up triggers a CPU retry. The terminal shows the active device. The upstream browser player caps playback at 15 fps.

For SuperTuxKart Lighthouse on a 32-GPU-core M1 Max with 64 GiB unified memory and PyTorch 2.14.1, these were the averages for 40 generated frames per preset after 5 warm-up frames. The speed column measures model output before the browser cap. Memory is peak process physical footprint as measured by macOS.

| Preset | Generated frames/s | Peak memory |
| --- | ---: | ---: |
| Fast | 18.3 | 637 MiB |
| Balanced | 13.1 | 660 MiB |
| Original decoder | 6.6 | 972 MiB |

Chromium displayed 15.0 fps over 91 consecutive frames in the Fast preset. Fast uses fewer denoising steps and less history. Its compact decoder also softens fine detail. Across 12 held-out frames decoded from the same latents, the compact decoder averaged 28.1 dB PSNR against the original.

## Local API

Use the address printed by **Start** or shown under **Open Player**. `GET /` serves the game page. The WebSocket at `/ws` accepts JSON text and returns binary JPEG frames interleaved with JSON status messages containing `fps`, `ckpt`, `steps` and `guidance`. Connecting a client takes control from the previous tab.

Use `GET /api/options` for the supported combinations and download status. Send `POST /api/race` with a selection to prepare the model, then open `/ws?race=<version>` with the returned version. A direct connection to `/ws` uses the active race, defaulting to Lighthouse on a fresh server.

```sh
curl --fail -H 'Content-Type: application/json' --data '{"model":"two_track_karts","course":"yoshi_falls","kart":"yoshi_1","preset":"fast"}' http://127.0.0.1:8765/api/race
```

For SuperTuxKart, send `{"keys":[1,0,1,0,0,0,0,0]}` to hold the accelerator and steer left. The eight positions are **accelerate, brake, left, right, drift, nitro, fire, rescue**. For Mario Kart DS the six positions are **accelerate, brake, left, right, drift, item**. Send zeroes to release the controls. Commands include `{"cmd":"restart"}`, `steps+`, `steps-`, `guidance+` and `guidance-`.

**curl** can fetch the game page. Replace the example port in each command with the one Pinokio assigned.

```sh
curl --fail http://127.0.0.1:8765/ --output player.html
```

**JavaScript** can drive the kart and save one generated frame. Run this as a Node.js 22+ ES module.

```js
import { writeFileSync } from "node:fs"

const socket = new WebSocket("ws://127.0.0.1:8765/ws")
socket.binaryType = "arraybuffer"
socket.onopen = () => socket.send(JSON.stringify({ keys: [1, 0, 1, 0, 0, 0, 0, 0] }))
socket.onmessage = ({ data }) => {
  if (typeof data === "string") return
  writeFileSync("frame.jpg", new Uint8Array(data))
  socket.close()
}
```

**Python** can use the launcher's installed `aiohttp` package to restart a drive and receive a frame.

```python
import asyncio
from pathlib import Path

from aiohttp import ClientSession, WSMsgType

async def main():
    async with ClientSession() as session:
        async with session.ws_connect("http://127.0.0.1:8765/ws") as ws:
            await ws.send_json({"cmd": "restart"})
            await ws.send_json({"keys": [1, 0, 0, 0, 0, 0, 0, 0]})
            async for message in ws:
                if message.type == WSMsgType.BINARY:
                    Path("frame.jpg").write_bytes(message.data)
                    return

asyncio.run(main())
```

## Credits

Ali Abbas Panju released the Kart-WM code under MIT and the Lighthouse weights under CC BY-SA 4.0. The launcher icon is a frame generated from those weights. SuperTuxKart artwork is credited to the SuperTuxKart team. The compact decoder by Ollin Boer Bohan is MIT-licensed. [Kart-WM source license](https://github.com/aliabbaspanju/kart-wm/blob/main/LICENSE) · [Lighthouse model and terms](https://huggingface.co/alipanju/supertuxkart-wm) · [Tiny AutoEncoder for FLUX.1](https://huggingface.co/madebyollin/taef1)

Install fetches the Lighthouse soundtrack, “Klabauter Dance” by Chris Leutwyler (Krobonil), from SuperTuxKart and converts it to AAC locally for browser playback. SuperTuxKart lists the recording under the GPL. [Music credits and license](https://svn.code.sf.net/p/supertuxkart/code/stk-assets/music/licenses.txt)

Mario Kart DS courses play “Pure Raceway” by MintoDog, a loopable original racing theme released under CC0. The MP3 ships with the launcher for offline playback. To use your own course music, place a file such as `app/kart-wm/roms/yoshi_falls_music.m4a` in the upstream checkout and start that race again. The other course IDs are `moo_moo_farm`, `waluigi_pinball`, and `delfino_square`. [Track and license](https://opengameart.org/content/pure-raceway)

The author publishes the Mario Kart DS checkpoints for non-commercial research and educational fan use. Each course bundle includes model weights, normalization statistics, and encoded start-line frames. [Model card and terms](https://huggingface.co/alipanju/kart-wm)
