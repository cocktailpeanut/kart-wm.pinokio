module.exports = {
  run: [{
    when: "{{exists('app/kart-wm')}}",
    method: "fs.rm",
    params: { path: "app/kart-wm" }
  }]
}
