const { environment, player } = require("./runtime")

module.exports = {
  daemon: true,
  run: [{
    method: "shell.run",
    params: {
      path: "app/kart-wm",
      ...environment,
      env: { PYTORCH_ENABLE_MPS_FALLBACK: "1" },
      message: `${player} --vae hf/taef1 --port {{port}}`,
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
