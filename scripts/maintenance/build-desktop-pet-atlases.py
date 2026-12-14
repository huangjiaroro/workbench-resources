"""Pack a supplied desktop-pet WebM collection into alpha-preserving WebP frame atlases."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import math
from pathlib import Path
import re
import subprocess
from zipfile import ZipFile

from PIL import Image


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path, help="a new asset directory")
    parser.add_argument("--ffmpeg", default="ffmpeg", help="FFmpeg with the libvpx VP9 decoder")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=False)

    with ZipFile(args.archive) as archive:
        manifest_file, = (name for name in archive.namelist() if re.fullmatch(r"manifest_v\d+\.json", name))
        manifest = json.loads(archive.read(manifest_file))
        spec = manifest["spec"]
        entries = manifest["clips"]
        files = [entry["file"] for entry in entries]
        if (
            len(set(files)) != len(files)
            or len(files) != manifest["count"]
            or set(files) != {name for name in archive.namelist() if name.endswith(".webm")}
            or not all(re.fullmatch(r"[a-z0-9_]+\.webm", name) for name in files)
            or spec["codec"] != "VP9"
            or not spec["alpha"]
        ):
            raise ValueError("Invalid desktop pet manifest")

        size, fps = 192, spec["fps"]
        frame_bytes = size * size * 4

        def convert(entry):
            filename = entry["file"]
            clip_id = filename.removesuffix(".webm")
            rgba = subprocess.run(
                [args.ffmpeg, "-v", "error", "-threads", "1", "-c:v", "libvpx-vp9",
                 "-i", "pipe:0", "-an", "-filter_threads", "1",
                 "-vf", f"scale={size}:{size}:flags=lanczos", "-pix_fmt", "rgba",
                 "-f", "rawvideo", "pipe:1"],
                input=archive.read(filename), stdout=subprocess.PIPE, check=True,
            ).stdout
            count, remainder = divmod(len(rgba), frame_bytes)
            if remainder or not count or count != round(entry["duration_seconds"] * fps):
                raise ValueError(f"Unexpected frame count in {filename}: {count}")

            columns = math.ceil(math.sqrt(count))
            rows = math.ceil(count / columns)
            atlas = Image.new("RGBA", (columns * size, rows * size))
            for index in range(count):
                offset = index * frame_bytes
                frame = Image.frombytes("RGBA", (size, size), rgba[offset:offset + frame_bytes])
                alpha = frame.getchannel("A")
                low, high = alpha.getextrema()
                if low != 0 or high == 0:
                    raise ValueError(f"Expected visible content and transparency in {filename} frame {index}")
                atlas.paste(frame, (index % columns * size, index // columns * size))
                if clip_id == "idle_blink" and index == 0:
                    frame.save(args.output / "poster.webp", lossless=True)
            atlas.save(args.output / f"{clip_id}.webp", quality=86, method=3)
            return {
                "id": clip_id, "frames": count, "columns": columns,
                "loop": entry.get("loop", clip_id.endswith("_loop") or clip_id == "idle_blink"),
                **({"label": entry["description"]} if entry.get("description") else {}),
            }

        with ThreadPoolExecutor(max_workers=4) as pool:
            clips = list(pool.map(convert, entries))

    with args.archive.open("rb") as source:
        sha256 = hashlib.file_digest(source, "sha256").hexdigest()
    (args.output / "catalog.json").write_text(
        json.dumps({"version": manifest["version"], "sourceSha256": sha256,
                    "size": size, "fps": fps, "clips": clips}, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )


if __name__ == "__main__":
    main()
