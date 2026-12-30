"""Finds the BOSS (SpotPass) AES key, the normal key of keyslot 0x38, in a boot9.bin dumped
from your own console with GodMode9, and writes it to worker/.dev.vars. The key belongs to
Nintendo: it is never printed and never committed. Which 16 bytes are the key is told by
their MD5, the one PretendoNetwork/boss-crypto checks too.

    python3 tools/boss_key.py path/to/boot9.bin [worker/.dev.vars]
"""

import hashlib
import os
import sys

KEY_MD5 = "86fbc2bb4cb703b2a4c6cc9961319926"
NAME = "BOSS_AES_KEY"


def find_key(boot9: bytes) -> bytes | None:
    for i in range(len(boot9) - 15):
        if hashlib.md5(boot9[i : i + 16]).hexdigest() == KEY_MD5:
            return boot9[i : i + 16]
    return None


def save(key: bytes, path: str) -> None:
    lines = []
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            lines = [line for line in f.read().splitlines() if not line.startswith(NAME + "=")]
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write("\n".join([*lines, f"{NAME}={key.hex()}"]) + "\n")


def main() -> None:
    if len(sys.argv) not in (2, 3):
        sys.exit(__doc__)
    with open(sys.argv[1], "rb") as f:
        key = find_key(f.read())
    if key is None:
        sys.exit("The key is not in this file: is it a full boot9.bin (64 KB)?")
    path = sys.argv[2] if len(sys.argv) == 3 else "worker/.dev.vars"
    save(key, path)
    print(f"Key found (MD5 matches), written to {path}")


if __name__ == "__main__":
    main()
