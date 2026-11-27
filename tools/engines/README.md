# Bundled VM engines (third-party)

This folder vendors the one external obfuscator that actually runs offline here
and produces output that works on Roblox executors, plus the Lua runtime it needs.
`tools/vm_engine.py` drives it; `obfuscate.py --engine` and the app expose it.

## What's here

- `prometheus/` — the **Prometheus** Lua obfuscator by levno-710 (pure Lua).
  Its `Vmify` step compiles your script into a bytecode **VM**: at runtime the
  source is never rebuilt as text, which is the real "an AI can't just read it
  back" property. We invoke it with `--LuaU` so the output runs on executors.
  Presets used: **Weak** and **Medium** (Medium = VM + string encryption +
  anti-tamper). **Strong** is deliberately not exposed — it nests a VM inside a
  VM and the result is pathologically slow even for tiny scripts.
- `lua51/` — a **Lua 5.1.5** interpreter (`lua.exe` + `lua5.1.dll`) used only to
  run Prometheus. These are **prebuilt binaries** taken from the obfuscator pack
  the user provided (originally from the Boroinide bundle). They are third-party
  and were vendored at the user's explicit request so the app is self-contained.

## Pipeline

`your script → [VM engine, e.g. Prometheus Medium] → [our chained loader layers]`

The VM defeats "read the source back"; our outer layer (see `../obf_engine.py`)
defeats every format-specific deobfuscator because it matches no known format.
Verified: the combined output runs identically in `luau.exe`.

## IronBrew2 (ib2/) — bug-fixed bytecode VM

`ib2/` is the pack's IronBrew2-JS port, which shipped **broken** (its VM crashed
even in native Lua 5.1). We studied the source and fixed **8 bugs** — SETTABLE RK
handling, TAILCALL result wrapping, VARARG top, SETLIST-from-varargs, TFORLOOP
operand order, two code-gen separators, and the big one: a control-flow pass
(`TestFlip`) that flipped comparison senses and inverted `if`/`while` conditions
on ~half of random layouts (the recursion bug). It now passes a 23-case feature
harness (recursion, varargs, pairs/ipairs, metatables, OOP) on every seed.

Driven by `vm_engine.py` (engine id `ib2`). Needs **node** + the vendored
`lua51/LuaC.exe`. Run with super-operators OFF (that transform folds opcodes
across `return` and emits invalid Lua). Input must be Lua-5.1-compatible — `luac`
rejects Luau-only syntax (type annotations, `continue`, `+=`, backtick strings);
for those scripts, use Prometheus instead.

## AzureVM (azurevm/) — Prometheus fork

`azurevm/` is a souped-up Prometheus fork (same CLI, many extra presets:
Hardcore, AzureGod, Immortal, Luraph15…). Runs on the vendored Lua 5.1 with
`--LuaU`, verified to produce executor-compatible output. Exposed as engine ids
`azurevm-strong` and `azurevm-hardcore`.

## Why the rest of the pack isn't wired in

The user's pack had ~21 obfuscators. The rest can't run cleanly here, honestly:

- **Catph** — pure Lua and has a CLI, but every preset (catph/customvm/
  ironbrew2/luaubc) emits broken or non-terminating output. Would need debugging
  like IB2 did; not wired in.
- **MoonSec-v3** (`moonsec/`) — a Node CLI (no deps), IronBrew2-family, debugged
  partway. Fixed its CLOSURE proto-index bug (`src/vm/handlers.js`, `R[IB+1]`),
  which got method calls and varargs working. But multiret, metatables, and —
  fundamentally — recursion/closures are still broken: MoonSec **discards the
  upvalue pseudo-instructions** when it serializes (`src/bytecode/serialize.js`),
  so closures can't capture variables. Fixing that is a serialize/VM redesign, not
  a bug fix. Left vendored for reference but **NOT wired in** — a VM that breaks
  recursion/closures would silently corrupt real scripts, and three working VMs
  (Prometheus, AzureVM, IronBrew2) already cover this.
- **Veil / Oxyfuscator / ironveil / Nova** — **TypeScript** (Nova is a full React +
  Netlify web app). Each needs `npm install` + a `tsc` build, i.e. downloading
  untrusted npm dependency trees. Not built here.
- **LuaObfuscatorV2** — written in **Rust**; needs `cargo` + `luac` to build. Its
  *techniques* (string encryption, numeric mutation) are instead **ported into our
  own engine** — see `../obf_engine.py` `transform_source()` and the
  `--encrypt-strings` / `--mutate-numbers` flags.
- **NeuroForgeVM** — ships an ~830 MB prebuilt `.exe`; not something to run blindly.
- **PSU** — .NET; needs a build toolchain.
- **MoonSec / Nova / Veil / AzureVM / Catph / Claudium / Clyde / Oxyfuscator /
  XFuscator / …** — Lua-source obfuscators that each need their own interpreter
  setup and have bespoke, undocumented entry points; not reliably runnable offline.

`vm_engine.py` is structured so another engine can be added as one more id if it's
ever made to run reliably.

## Licensing note

These are third-party projects under their own licenses (Prometheus: see its repo;
Lua: MIT). They're included here for your personal use of the protector tool.
