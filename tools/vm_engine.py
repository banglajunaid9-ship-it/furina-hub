#!/usr/bin/env python3
"""
Furina Protector - third-party VM engine bridge.

Runs a vendored, offline obfuscator over a script BEFORE our own chained loader
wraps it. The headline engine is Prometheus (levno-710), a real Lua obfuscator
whose `Vmify` step compiles the script into a bytecode VM - the source is never
reconstructed as plain text at runtime, which is the genuine "an AI can't just
read it back" property a plain loadstring loader can't give you.

Why this and not the others in the pack:
  * Prometheus is pure Lua, self-contained, and its `--LuaU` target emits output
    that runs on Roblox executors (verified in luau.exe and on the Real executor).
  * IronBrew2-JS needs stock Lua 5.1 `luac` and, with every luac in the pack,
    emits a VM that crashes even in native Lua 5.1 - it's broken here.
  * NeuroForgeVM ships an 830 MB prebuilt binary; the .NET ones (PSU) need a build
    toolchain. Those aren't wired in.

Engines are chainable: run a VM engine here, then pass the result through
obf_engine.obfuscate() for the custom outer layers. The VM defeats "read the
source back"; the outer layer defeats every format-specific deobfuscator.

The Prometheus run shells out to a vendored Lua 5.1 interpreter
(tools/engines/lua51/lua.exe). That interpreter and Prometheus itself are
third-party code vendored from the user's obfuscator pack; see
tools/engines/README.md.
"""

from __future__ import annotations

import os
import subprocess
import tempfile

import random
import shutil

_HERE = os.path.dirname(os.path.abspath(__file__))
_ENGINES = os.path.join(_HERE, "engines")
_LUA = os.path.join(_ENGINES, "lua51", "lua.exe")
_LUA51_DIR = os.path.join(_ENGINES, "lua51")
_PROM_CLI = os.path.join(_ENGINES, "prometheus", "cli.lua")
_AZ_DIR = os.path.join(_ENGINES, "azurevm")
_AZ_CLI = os.path.join(_AZ_DIR, "cli.lua")
_IB2_RUN = os.path.join(_ENGINES, "ib2", "run.js")

# Presets we expose. "Strong" (double Vmify) is intentionally omitted: it nests a
# VM inside a VM and the output is pathologically slow even for tiny scripts.
PROMETHEUS_PRESETS = ("Weak", "Medium")

# Engine ids usable from the CLI / app. "none" means skip the VM stage.
# ib2 = our bug-fixed IronBrew2 bytecode VM (8 opcode/codegen bugs fixed).
# (Stacking two VMs was tried and dropped: virtualizing one VM's output with the
#  other is pathologically slow and hangs.)
# AzureVM is a souped-up Prometheus fork (same CLI, many extra presets).
AZUREVM_PRESETS = ("Strong", "Hardcore")

ENGINES = (
    "none",
    "prometheus-weak",
    "prometheus-medium",
    "ib2",
    "azurevm-strong",
    "azurevm-hardcore",
)


class VMEngineError(RuntimeError):
    pass


def available() -> bool:
    """True when the vendored Prometheus toolchain is present and runnable."""
    return os.path.isfile(_LUA) and os.path.isfile(_PROM_CLI)


def _run_prometheus(source: str, preset: str, *, timeout: int = 120) -> str:
    if not available():
        raise VMEngineError(
            "Prometheus engine not vendored (tools/engines/lua51 + "
            "tools/engines/prometheus missing)."
        )
    if preset not in PROMETHEUS_PRESETS:
        raise VMEngineError(f"unknown Prometheus preset: {preset!r}")

    tmpdir = tempfile.mkdtemp(prefix="furina_vm_")
    in_path = os.path.join(tmpdir, "in.lua")
    out_path = os.path.join(tmpdir, "out.lua")
    # latin1/surrogateescape round-trips arbitrary bytes without loss.
    with open(in_path, "w", encoding="utf-8", errors="surrogateescape", newline="\n") as f:
        f.write(source)

    cmd = [
        _LUA, _PROM_CLI,
        "--preset", preset,
        "--LuaU",          # emit Luau-compatible output (runs on executors)
        "--nocolors",
        "--o", out_path,
        in_path,
    ]
    try:
        proc = subprocess.run(
            cmd, cwd=os.path.join(_ENGINES, "prometheus"),
            capture_output=True, text=True, timeout=timeout,
        )
    except subprocess.TimeoutExpired as e:
        raise VMEngineError(f"Prometheus timed out after {timeout}s") from e

    if not os.path.isfile(out_path) or os.path.getsize(out_path) == 0:
        log = (proc.stdout or "") + "\n" + (proc.stderr or "")
        # Prometheus prints a parser error when it can't handle the syntax
        # (e.g. some Luau-only constructs). Surface a short, useful message.
        tail = "\n".join(l for l in log.splitlines() if l.strip())[-600:]
        raise VMEngineError(
            "Prometheus produced no output. This usually means the script uses "
            "syntax its parser rejects. Details:\n" + tail
        )

    with open(out_path, "r", encoding="utf-8", errors="surrogateescape") as f:
        return f.read()


def _run_azurevm(source: str, preset: str, *, timeout: int = 120) -> str:
    """Run the vendored AzureVM (a Prometheus fork). Same CLI as Prometheus."""
    if not os.path.isfile(_AZ_CLI):
        raise VMEngineError("AzureVM engine not vendored (tools/engines/azurevm).")
    if preset not in AZUREVM_PRESETS:
        raise VMEngineError(f"unknown AzureVM preset: {preset!r}")

    tmpdir = tempfile.mkdtemp(prefix="furina_az_")
    in_path = os.path.join(tmpdir, "in.lua")
    out_path = os.path.join(tmpdir, "out.lua")
    with open(in_path, "w", encoding="utf-8", errors="surrogateescape", newline="\n") as f:
        f.write(source)

    cmd = [_LUA, _AZ_CLI, "--preset", preset, "--LuaU", "--nocolors",
           "--o", out_path, in_path]
    try:
        proc = subprocess.run(cmd, cwd=_AZ_DIR, capture_output=True,
                              text=True, timeout=timeout)
    except subprocess.TimeoutExpired as e:
        raise VMEngineError(f"AzureVM timed out after {timeout}s") from e

    if not os.path.isfile(out_path) or os.path.getsize(out_path) == 0:
        log = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()
        raise VMEngineError(
            "AzureVM produced no output (likely Luau-only syntax its parser "
            "rejects).\n" + log[-600:]
        )
    with open(out_path, "r", encoding="utf-8", errors="surrogateescape") as f:
        return f.read()


def ib2_available() -> bool:
    """True when the vendored IronBrew2 VM + luac + node are present."""
    return (
        os.path.isfile(_IB2_RUN)
        and os.path.isfile(os.path.join(_LUA51_DIR, "LuaC.exe"))
        and shutil.which("node") is not None
    )


def _run_ib2(source: str, *, timeout: int = 120) -> str:
    """Run the vendored (bug-fixed) IronBrew2 VM obfuscator.

    Super-operators are left OFF (--no-super-ops): that transform folds opcodes
    across `return`/tailcall boundaries and emits invalid Lua. Everything else
    (control-flow obfuscation, opcode mutation, constant/bytecode handling) is on.
    A random IB2SEED per run keeps outputs unique.
    """
    if not ib2_available():
        raise VMEngineError(
            "IB2 engine unavailable (needs tools/engines/ib2/run.js, "
            "tools/engines/lua51/LuaC.exe, and node on PATH)."
        )
    tmpdir = tempfile.mkdtemp(prefix="furina_ib2_")
    in_path = os.path.join(tmpdir, "in.lua")
    out_path = os.path.join(tmpdir, "out.lua")
    with open(in_path, "w", encoding="utf-8", errors="surrogateescape", newline="\n") as f:
        f.write(source)

    env = dict(os.environ)
    # Put the vendored luac dir first so run.js's `where luac` finds LuaC.exe.
    env["PATH"] = _LUA51_DIR + os.pathsep + env.get("PATH", "")
    env["IB2SEED"] = str(random.randint(1, 2_000_000_000))

    cmd = [
        "node", _IB2_RUN, in_path, out_path,
        "--no-super-ops", "--no-minify",
    ]
    try:
        proc = subprocess.run(
            cmd, capture_output=True, text=True, timeout=timeout, env=env,
        )
    except subprocess.TimeoutExpired as e:
        raise VMEngineError(f"IB2 timed out after {timeout}s") from e

    if not os.path.isfile(out_path) or os.path.getsize(out_path) == 0:
        log = ((proc.stdout or "") + "\n" + (proc.stderr or "")).strip()
        raise VMEngineError(
            "IB2 produced no output. The script may use Luau-only syntax that "
            "Lua 5.1's luac rejects (type annotations, `continue`, `+=`, backtick "
            "strings). Details:\n" + log[-600:]
        )

    with open(out_path, "r", encoding="utf-8", errors="surrogateescape") as f:
        return f.read()


def apply_engine(source: str, engine: str) -> str:
    """Apply a VM engine by id. 'none' returns the source unchanged."""
    if engine in (None, "", "none"):
        return source
    if engine == "prometheus-weak":
        return _run_prometheus(source, "Weak")
    if engine == "prometheus-medium":
        return _run_prometheus(source, "Medium")
    if engine == "ib2":
        return _run_ib2(source)
    if engine == "azurevm-strong":
        return _run_azurevm(source, "Strong")
    if engine == "azurevm-hardcore":
        return _run_azurevm(source, "Hardcore")
    raise VMEngineError(f"unknown engine: {engine!r}")
