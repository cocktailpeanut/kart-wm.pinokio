const { environment, player, offline } = require("./runtime")

const needsOriginal = "{{args && args.preset === 'original' && (!exists('app/kart-wm/hf/flux/vae/config.json') || !exists('app/kart-wm/hf/flux/vae/diffusion_pytorch_model.safetensors'))}}"

module.exports = {
  daemon: true,
  run: [{
    when: needsOriginal,
    method: "hf.login"
  }, {
    when: needsOriginal,
    method: "hf.download",
    params: {
      _: ["black-forest-labs/FLUX.1-schnell", "vae/config.json", "vae/diffusion_pytorch_model.safetensors"],
      revision: "169573f54945f633efbe126a40a5676b4228363c",
      "local-dir": "app/kart-wm/hf/flux"
    }
  }, {
    method: "shell.run",
    params: {
      path: "app/kart-wm",
      ...environment,
      env: offline,
      message: `${player} {{args && args.preset === 'original' ? '--vae hf/flux/vae --window 16 --steps 5' : args && args.preset === 'balanced' ? '--vae hf/taef1 --window 8 --steps 3' : '--vae hf/taef1'}} --port {{port}}`,
      on: [{
        event: "/(http:\\/\\/[0-9.:]+)/",
        done: true
      }]
    }
  }, {
    method: "local.set",
    params: { url: "{{input.event[1]}}" }
  }]
}
