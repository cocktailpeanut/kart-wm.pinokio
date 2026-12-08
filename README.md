# Kart-WM for Pinokio

[![Kart-WM gameplay preview](media/kart-preview.webp)](media/kart-cropped.mp4)

[Watch the full 32-second clip with sound](media/kart-cropped.mp4)

[![Install with Pinokio](https://badges.pinokio.co/install.svg)](https://pinokio.co/resolve?url=https://github.com/cocktailpeanut/kart-wm.pinokio)

Drive Tux around SuperTuxKart's Lighthouse track. Your computer generates each 128×128 frame from the previous frames and your steering inputs, then streams it to your browser. The launcher includes the published checkpoint and starting drives. You can play without collecting data, training a model, or supplying a ROM. [Kart-WM](https://github.com/aliabbaspanju/kart-wm) · [Lighthouse model](https://huggingface.co/alipanju/supertuxkart-wm)

## Install and play

1. Open this launcher in Pinokio and select **Install**. It downloads the upstream source, creates a Python environment, downloads about 664 MB of model and starting data, and generates a frame to check the installation.
2. Select **Start · Fast**. Pinokio opens the player once the model has warmed up. The default installation uses public downloads and runs offline after setup.
3. Hold **↑** to accelerate. Use **← / →** to steer, **↓** to brake or reverse, **Space** to drift, and **N** for nitro. **Backspace** restarts the drive, **M** toggles the Lighthouse soundtrack, and **R** records video in browsers that support canvas recording. Touch controls appear on touchscreens.

| Start option | What changes |
| --- | --- |
| **Start · Fast** | Uses the compact TAEF1 decoder, a 4-frame window and 2 denoising steps. This default prioritizes responsive controls and low memory use. |
| **Start · Balanced** | Uses TAEF1, an 8-frame window and 3 denoising steps. The model sees more driving history at the cost of a slower frame rate. |
| **Start · Original decoder** | Uses the original FLUX decoder, a 16-frame window and 5 steps for finer detail. Its first run downloads another 168 MB. Accept the model access conditions on Hugging Face, then sign in when Pinokio prompts. [FLUX.1-schnell access](https://huggingface.co/black-forest-labs/FLUX.1-schnell) |

Stop the running player in Pinokio to change presets. During a race you can change the number of denoising steps and the steering guidance in the browser. One browser tab controls the model at a time.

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

On a 32-GPU-core M1 Max with 64 GiB unified memory and PyTorch 2.14.1, these were the averages for 40 generated frames per preset after 5 warm-up frames. The speed column measures model output before the browser cap. Memory is peak process physical footprint as measured by macOS.

| Preset | Generated frames/s | Peak memory |
| --- | ---: | ---: |
| Fast | 18.3 | 637 MiB |
| Balanced | 13.1 | 660 MiB |
| Original decoder | 6.6 | 972 MiB |

Chromium displayed 15.0 fps over 91 consecutive frames in the Fast preset. Fast uses fewer denoising steps and less history. Its compact decoder also softens fine detail. Across 12 held-out frames decoded from the same latents, the compact decoder averaged 28.1 dB PSNR against the original.

## Local API

Use the address printed by **Start** or shown under **Open Player**. `GET /` serves the game page. The WebSocket at `/ws` accepts JSON text and returns binary JPEG frames interleaved with JSON status messages containing `fps`, `ckpt`, `steps` and `guidance`. Connecting a client takes control from the previous tab.

Send `{"keys":[1,0,1,0,0,0,0,0]}` to hold the accelerator and steer left. The eight positions are **accelerate, brake, left, right, drift, nitro, fire, rescue**. Send eight zeroes to release all controls. Commands include `{"cmd":"restart"}`, `steps+`, `steps-`, `guidance+` and `guidance-`.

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

The upstream project also includes a Mario Kart DS research pipeline and a hosted demo. Its Mario Kart courses require separate checkpoints and starting data for local play. [Mario Kart DS documentation](https://github.com/aliabbaspanju/kart-wm/blob/main/docs/mario-kart-ds.md) · [Author's demo](https://alipanju.com/kart-wm/)
