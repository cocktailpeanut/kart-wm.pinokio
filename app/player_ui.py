"""Configuration and on-demand assets for the local Kart-WM web player."""

import asyncio
import logging
from argparse import Namespace
from pathlib import Path
from urllib.parse import urlsplit

from aiohttp import web
from huggingface_hub import hf_hub_download
from huggingface_hub.errors import GatedRepoError
from game_wms.mkds.karts import KARTS
from game_wms.tuxkart.web import Server

APP = Path(__file__).resolve().parent
MODEL_ROOT = Path("hf/kart-wm")
MODEL_REVISION = "1f2d5ee644e638f4c5b4525098595c7a19dffb1b"
FLUX_REVISION = "169573f54945f633efbe126a40a5676b4228363c"
BUNDLE_FILES = ("weights.pt", "stats.json", "starts.pt")
DECODER_FILES = ("config.json", "diffusion_pytorch_model.safetensors")
COURSES = ("yoshi_falls", "moo_moo_farm", "waluigi_pinball", "delfino_square")
MODELS = {
    "lighthouse": ("stk", ["lighthouse"], ["tux"], "Lighthouse"),
    "two_track_karts": ("mkds", list(COURSES[:2]), KARTS, "Two courses · 16 karts"),
    **{track: ("mkds", [track], ["mario_1"], "Course model · Mario") for track in COURSES},
    **{f"{track}_karts": ("mkds", [track], KARTS, "Course model · 16 karts") for track in COURSES[:2]},
}
# The DS models start parked. Shortening their 15-frame history can keep them on the grid.
PRESETS = {
    "mkds": {"fast": (16, 2), "balanced": (16, 3), "original": (16, 5)},
    "stk": {"fast": (4, 2), "balanced": (8, 3), "original": (16, 5)},
}
DEFAULT = ("lighthouse", "lighthouse", "tux", "fast")


def bundle_path(model):
    return MODEL_ROOT / "mkds" / model


def installed(folder, names):
    return all((folder / name).is_file() for name in names)


def prepare_assets(args, selection, token):
    model, course, kart, preset = selection
    options = Namespace(**vars(args))
    game = MODELS[model][0]
    options.window, options.steps = PRESETS[game][preset]
    if model != "lighthouse":
        folder = bundle_path(model)
        for name in BUNDLE_FILES:
            if not (folder / name).is_file():
                hf_hub_download("alipanju/kart-wm", f"mkds/{model}/{name}", revision=MODEL_REVISION,
                                local_dir=MODEL_ROOT)
        options.ckpt, options.data = folder / "weights.pt", folder
        options.grid = f"{course}.{kart}"
    if preset == "original":
        options.vae = Path("hf/flux/vae")
        for name in DECODER_FILES:
            if not (options.vae / name).is_file():
                hf_hub_download("black-forest-labs/FLUX.1-schnell", f"vae/{name}", revision=FLUX_REVISION,
                                local_dir=options.vae.parent, token=token or None)
    return options


def create_app(args, start_game):
    server = Server(None)
    selection, version = None, 0
    changing = asyncio.Lock()
    lighthouse_music = Path("data/web_cache/klabauter_dance.m4a")

    def race_music(course):
        if course == "lighthouse":
            return "music.m4a" if lighthouse_music.is_file() else None
        if (Path("roms") / f"{course}_music.m4a").is_file():
            return f"music/{course}.m4a"
        return "music/super-mario-kart-title-screen.mp3"

    async def catalog(request):
        models = {key: dict(game=game, courses=courses, karts=karts, label=label,
                            installed=key == "lighthouse" or installed(bundle_path(key), BUNDLE_FILES))
                  for key, (game, courses, karts, label) in MODELS.items()}
        return web.json_response({"models": models, "presets": PRESETS, "originalInstalled": installed(Path("hf/flux/vae"), DECODER_FILES)})

    async def configure(request):
        nonlocal selection, version
        if request.content_type != "application/json":
            raise web.HTTPUnsupportedMediaType()
        try:
            data = await request.json()
            model, course, kart, preset = chosen = tuple(data[k] for k in ("model", "course", "kart", "preset"))
            game, courses, karts, _ = MODELS[model]
            token = data.get("token", "")
            if course not in courses or kart not in karts or preset not in PRESETS[game] or not isinstance(token, str):
                raise ValueError
        except (KeyError, TypeError, ValueError):
            return web.json_response({"error": "Choose a valid model, course, kart and quality."}, status=400)
        if changing.locked():
            return web.json_response({"error": "Another race is loading. Try again when it finishes."}, status=409)
        async with changing:
            if selection != chosen:
                try:
                    options = await asyncio.to_thread(prepare_assets, args, chosen, token)
                    if server.current is not None:
                        await server.current.close()
                    # Use the same single inference thread as the racing loop.
                    selection = None
                    server.game = None
                    server.game = await server.gpu_call(start_game, options)
                except GatedRepoError:
                    return web.json_response({"error": "Accept FLUX.1-schnell access on Hugging Face, then enter a read token.", "auth": True}, status=403)
                except Exception as error:
                    logging.error("Race setup failed (%s)", type(error).__name__)
                    message = str(error).replace(token, "[redacted]") if token else str(error)
                    return web.json_response({"error": f"Could not prepare this race. {message[:400]}"}, status=503)
                selection = chosen
            server.game.steps = PRESETS[game][preset][1]
            server.game.guidance = 1.0
            version += 1
            return web.json_response({"version": version, "music": race_music(course)})

    async def socket(request):
        nonlocal selection
        if changing.locked():
            raise web.HTTPConflict(text="Race setup in progress.")
        if "race" in request.query and request.query["race"] != str(version):
            raise web.HTTPConflict(text="Race settings changed.")
        if server.game is None:
            if "race" in request.query:
                raise web.HTTPConflict(text="Select your race again.")
            async with changing:
                server.game = await server.gpu_call(start_game, args)
                selection = DEFAULT if not (args.window or args.steps) else None
        return await server.socket(request)

    @web.middleware
    async def same_origin(request, handler):
        origin = request.headers.get("Origin")
        if origin and urlsplit(origin).netloc != request.host:
            raise web.HTTPForbidden()
        return await handler(request)

    app = web.Application(middlewares=[same_origin], client_max_size=8192)
    for route, path in {"/": APP / "player.html", "/player.js": APP / "player.js",
                        "/player.css": APP / "player.css", "/favicon.ico": APP.parent / "icon.jpg",
                        "/preview.webp": APP.parent / "media/kart-preview.webp"}.items():
        async def serve(request, path=path):
            return web.FileResponse(path)
        app.router.add_get(route, serve)
    async def soundtrack(request):
        course = request.match_info.get("course")
        if course is None:
            path = lighthouse_music
        elif course in COURSES:
            path = Path("roms") / f"{course}_music.m4a"
        else:
            raise web.HTTPNotFound()
        if not path.is_file():
            raise web.HTTPNotFound()
        return web.FileResponse(path, headers={"Content-Type": "audio/mp4"})

    app.router.add_get("/music.m4a", soundtrack)
    app.router.add_get("/music/{course}.m4a", soundtrack)
    app.router.add_get("/music/super-mario-kart-title-screen.mp3", lambda request:
                       web.FileResponse(APP.parent / "media/super-mario-kart-title-screen.mp3", headers={"Content-Type": "audio/mpeg"}))
    app.router.add_get("/api/options", catalog)
    app.router.add_post("/api/race", configure)
    app.router.add_get("/ws", socket)

    async def shutdown(app):
        if server.current is not None:
            await server.current.close()
        server.gpu.shutdown(wait=True)

    app.on_shutdown.append(shutdown)
    return app
