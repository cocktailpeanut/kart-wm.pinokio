const { intelMac, environment, player, offline } = require("./runtime")

const torch = 'uv pip install --python python "torch>=2.5,<2.15"'
let installTorch = torch
if (intelMac) {
  installTorch = "conda install -y -c conda-forge pytorch=2.10"
} else if (process.platform !== "darwin") {
  const cpu = `${torch} --torch-backend cpu`
  installTorch = `{{gpu === 'nvidia' ? '${torch} --torch-backend auto || ${cpu}' : '${cpu}'}}`
}

module.exports = {
  requires: { bundle: "ai" },
  run: [{
    when: "{{!exists('app/kart-wm/.git')}}",
    method: "shell.run",
    params: { message: "git clone https://github.com/aliabbaspanju/kart-wm.git app/kart-wm" }
  }, {
    when: "{{exists('app/kart-wm/.installed')}}",
    method: "fs.rm",
    params: { path: "app/kart-wm/.installed" }
  }, {
    method: "hf.download",
    params: {
      _: ["madebyollin/taef1", "config.json", "diffusion_pytorch_model.safetensors"],
      revision: "b1b2d00e9e440cfbf3dedb34266864da86016ceb",
      "local-dir": "app/kart-wm/hf/taef1"
    }
  }, {
    method: "hf.download",
    params: {
      _: [
        "alipanju/supertuxkart-wm", "ckpt.pt", "data/stats.json",
        "data/val/actions.npy", "data/val/episode_start.npy", "data/val/lap_distance.npy",
        "data/val/latents.npy", "data/val/mode.npy", "data/val/track_offset.npy"
      ],
      revision: "f927937479522e8a169e042b879b819b74ea73d9",
      "local-dir": "app/kart-wm/hf/supertuxkart-wm"
    }
  }, {
    when: "{{!exists('app/kart-wm/data/web_cache/klabauter_dance.ogg')}}",
    method: "fs.download",
    params: {
      uri: "https://svn.code.sf.net/p/supertuxkart/code/stk-assets/music/klabauter_dance.ogg?p=18627",
      path: "app/kart-wm/data/web_cache/klabauter_dance.ogg"
    }
  }, {
    method: "shell.run",
    params: {
      path: "app/kart-wm",
      ...environment,
      message: [
        installTorch,
        'uv pip install --python python "diffusers==0.41.0" "aiohttp==3.14.5" "pillow==12.3.0" numpy safetensors tqdm accelerate'
      ]
    }
  }, {
    method: "shell.run",
    params: {
      path: "app/kart-wm",
      ...environment,
      env: offline,
      message: [
        "ffmpeg -nostdin -y -loglevel error -i data/web_cache/klabauter_dance.ogg -c:a aac -b:a 160k data/web_cache/klabauter_dance.m4a",
        `${player} --vae hf/taef1 --check`
      ]
    }
  }, {
    method: "fs.write",
    params: { path: "app/kart-wm/.installed", text: "ready" }
  }]
}
