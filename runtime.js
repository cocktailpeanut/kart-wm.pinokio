// Intel macOS gets current CPU builds of PyTorch from conda-forge.
const intelMac = process.platform === "darwin" && process.arch === "x64"
const windowsArm = process.platform === "win32" && process.arch === "arm64"

module.exports = {
  intelMac,
  player: "python -u ../play.py --ckpt hf/supertuxkart-wm/ckpt.pt --data hf/supertuxkart-wm/data",
  offline: { HF_HUB_OFFLINE: "1", PYTORCH_ENABLE_MPS_FALLBACK: "1" },
  environment: intelMac
    ? { conda: { path: ".conda-env", python: "python=3.11" } }
    : { venv: ".venv", venv_python: windowsArm ? "3.12" : "3.11" }
}
