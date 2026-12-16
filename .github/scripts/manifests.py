"""Writes the update manifests next to the release files.

latest.json       -> Tauri updater (v3+)
latest.yml        -> electron-updater on Windows (lets v2.x installs update to v3)
latest-linux.yml  -> electron-updater for the v2.x AppImage
"""
import base64, datetime, hashlib, json, os, sys

dist, version = sys.argv[1], sys.argv[2]
base = f"https://github.com/LuLuneGMD/LuLune-Auto-Clicker/releases/download/v{version}"
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def path(name):
    return os.path.join(dist, name)


def sig(name):
    p = path(name + ".sig")
    return open(p, encoding="utf-8").read().strip() if os.path.exists(p) else None


platforms = {}
for key, name in [
    ("windows-x86_64", "LuLuneAutoClicker-Setup.exe"),
    ("darwin-aarch64", "LuLuneAutoClicker-macOS-arm64.app.tar.gz"),
    ("darwin-x86_64", "LuLuneAutoClicker-macOS-x64.app.tar.gz"),
    ("linux-x86_64", "LuLuneAutoClicker-Linux.AppImage"),
]:
    s = sig(name)
    if s and os.path.exists(path(name)):
        platforms[key] = {"signature": s, "url": f"{base}/{name}"}

if platforms:
    json.dump({"version": version, "notes": f"LuLune AutoClicker v{version}", "pub_date": now, "platforms": platforms},
              open(path("latest.json"), "w", encoding="utf-8"), indent=2)
    print("latest.json:", ", ".join(platforms))
else:
    print("no updater signatures: latest.json skipped")


def electron_yml(file_name, out_name):
    p = path(file_name)
    if not os.path.exists(p):
        return
    data = open(p, "rb").read()
    sha = base64.b64encode(hashlib.sha512(data).digest()).decode()
    yml = (f"version: {version}\nfiles:\n  - url: {file_name}\n    sha512: {sha}\n    size: {len(data)}\n"
           f"path: {file_name}\nsha512: {sha}\nreleaseDate: '{now}'\n")
    open(path(out_name), "w", encoding="utf-8").write(yml)
    print(out_name, "->", file_name)


electron_yml("LuLuneAutoClicker-Setup.exe", "latest.yml")
electron_yml("LuLuneAutoClicker-Linux.AppImage", "latest-linux.yml")
