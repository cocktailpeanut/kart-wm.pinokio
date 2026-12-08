module.exports = {
  version: "7.0",
  ...require("./pinokio.json"),
  menu: async (kernel, info) => {
    for (const [script, label] of [["update.js", "Updating"], ["install.js", "Installing"], ["reset.js", "Resetting"]]) {
      if (info.running(script)) {
        return [{ default: true, icon: "fa-solid fa-terminal", text: label, href: script }]
      }
    }
    if (info.running("start.js")) {
      const state = info.local("start.js")
      const terminal = { icon: "fa-solid fa-terminal", text: "Terminal", href: "start.js" }
      if (state && state.url) {
        return [{ default: true, icon: "fa-solid fa-flag-checkered", text: "Open Player", href: state.url }, terminal]
      }
      return [{ ...terminal, default: true }]
    }
    const install = { icon: "fa-solid fa-download", text: "Install", href: "install.js" }
    const reset = {
      icon: "fa-solid fa-trash-can", text: "Reset", href: "reset.js",
      confirm: "Remove the Kart-WM checkout, its local models, environment, and any files you added inside app/kart-wm?"
    }
    if (!info.exists("app/kart-wm/.installed")) {
      const menu = [{ ...install, default: true }]
      if (info.exists("app/kart-wm")) menu.push(reset)
      return menu
    }
    return [
      { default: true, icon: "fa-solid fa-play", text: "Start · Fast", href: "start.js" },
      { icon: "fa-solid fa-gauge-high", text: "Start · Balanced", href: "start.js", params: { preset: "balanced" } },
      { icon: "fa-solid fa-image", text: "Start · Original decoder", href: "start.js", params: { preset: "original" } },
      { icon: "fa-solid fa-rotate", text: "Update", href: "update.js" },
      install, reset
    ]
  }
}
