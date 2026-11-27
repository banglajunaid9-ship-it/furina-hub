'use strict';

const { decodeBytes, decodeConstant } = require('../encode');
const { deserializeProto } = require('../bytecode/serialize');
const { OpCode, RKASK } = require('../bytecode/opcodes');
const { ByteReader, getBits } = require('../util');

const HANDLER_HINTS = [
  { re: /stk\[inst\[\d+\]\]=stk\[inst\[\d+\]\](?![\.\[+\-*/^%])/, op: 'MOVE' },
  { re: /stk\[inst\[\d+\]\]=inst\[\d+\]\s*$/, op: 'LOADK' },
  { re: /stk\[inst\[\d+\]\]=\(inst\[\d+\]~=0\)/, op: 'LOADBOOL' },
  { re: /stk\[_i\]=nil/, op: 'LOADNIL' },
  { re: /env\[inst\[\d+\]\]=stk/, op: 'SETGLOBAL' },
  { re: /stk\[inst\[\d+\]\]=env\[/, op: 'GETGLOBAL' },
  { re: /stk\[inst\[\d+\]\]=\{\}/, op: 'NEWTABLE' },
  { re: /stk\[inst\[\d+\]\]=-stk/, op: 'UNM' },
  { re: /stk\[inst\[\d+\]\]=not stk/, op: 'NOT' },
  { re: /stk\[inst\[\d+\]\]=#stk/, op: 'LEN' },
  { re: /_s=_s\.\./, op: 'CONCAT' },
  { re: /^pc=inst\[\d+\]$/, op: 'JMP' },
  { re: /do return end/, op: 'RETURN' },
  { re: /for _i=0,_b-2 do/, op: 'VARARG' },
  { re: /stk\[_a\]=stk\[_a\]-stk\[_a\+2\]/, op: 'FORPREP' },
  { re: /_s>0 then if _i<=/, op: 'FORLOOP' },
  { re: /_base=\(_c-1\)\*50/, op: 'SETLIST' },
  { re: /wrap_proto|wrap\(/, op: 'CLOSURE' },
  { re: /stk\[_a\+1\]=_t/, op: 'SELF' },
  { re: / \+ /, op: 'ADD' },
  { re: / - /, op: 'SUB' },
  { re: / \* /, op: 'MUL' },
  { re: / \/ /, op: 'DIV' },
  { re: / % /, op: 'MOD' },
  { re: / \^ /, op: 'POW' },
  { re: /==/, op: 'EQ' },
  { re: /</, op: 'LT' },
  { re: /<=/, op: 'LE' },
  { re: /select\('#',\.\.\.\)|_R\(/, op: 'CALL' },
  { re: /stk\[inst\[\d+\]\]\(\)/, op: 'CALL' },
  { re: /upv\[/, op: 'GETUPVAL' },
];

function extractEncoded(src) {
  let best = '';
  const re = /\w+\(\w+,\"([^\"]+)\"\)/g;
  let m;
  while ((m = re.exec(src))) {
    if (m[1].length > best.length) best = m[1];
  }
  if (best.length > 16) return best;
  const longs = src.match(/\[(=*)\[([\s\S]*?)\]\1\]/g);
  if (!longs) throw new Error('no encoded bytecode string found');
  let longest = longs[0];
  for (const s of longs) if (s.length > longest.length) longest = s;
  const inner = longest.match(/\[(=*)\[([\s\S]*?)\]\1\]/);
  return inner[2];
}

function extractKeys(src) {
  const keys = [];
  const re = /\((\d+)\+\(function\(\) ?return 0 end\)\(\)\)/g;
  let m;
  while ((m = re.exec(src))) keys.push(parseInt(m[1], 10));
  if (!keys.length) {
    const re2 = /decode\w*\([^,]+,(\d+)\)/i;
    const m2 = src.match(re2);
    if (m2) keys.push(parseInt(m2[1], 10));
  }
  return keys;
}

function extractConstTypes(src) {
  const boolean = /if _t==(\d+) then[^\n]*~=0/.exec(src);
  const number = /elseif _t==(\d+) then[^\n]*gflt|_t==(\d+) then \w+=\w+\(\)/.exec(src);
  const string = /elseif _t==(\d+) then local _l=/.exec(src);
  const types = { boolean: 1, number: 2, string: 3, nil: 0 };
  const b = src.match(/if _t==(\d+) then _k\[_i\]=\(\w+\(\)~=0\)/);
  const n = src.match(/elseif _t==(\d+) then _k\[_i\]=\w+\(\)/);
  const s = src.match(/elseif _t==(\d+) then local _l=/);
  if (b) types.boolean = +b[1];
  if (n) types.number = +n[1];
  if (s) types.string = +s[1];
  return types;
}

function extractProtoFormat(src) {
  const order = [];
  const patterns = [
    { name: 'numparams', re: /_w+=_w+\(\)/ },
  ];
  const idxConst = src.indexOf('if _t==');
  const idxInst = src.indexOf('_e[');
  const idxFunc = src.indexOf('desN') >= 0 ? src.search(/_f\[_i\]=\w+\(\)/) : src.search(/_f\[_i\]=/);
  const idxParams = src.search(/params\w*=\w+\(\)/);
  const hits = [
    { name: 'constants', i: src.search(/if _t==/) },
    { name: 'instructions', i: src.search(/_e\[\d+\]=\w+\(\)/) },
    { name: 'functions', i: src.search(/_f\[_i\]=\w+\(\)/) },
    { name: 'numparams', i: src.search(/\w+=\w+\(\);local _K|_w+=_g8|_params=/) },
  ];
  const p1 = src.indexOf('local _K,_I,_F');
  const body = p1 >= 0 ? src.slice(p1, p1 + 2500) : src;
  const found = [];
  const c = body.search(/if _t==/);
  const ins = body.search(/_e\[/);
  const fn = body.search(/_f\[_i\]=/);
  const np = body.search(/or 0,_K|_params=\w+\(\)|,\w+=\w+\(\);local _n=/);
  const marks = [
    { name: 'constants', i: c },
    { name: 'instructions', i: ins },
    { name: 'functions', i: fn },
  ];
  const npMatch = body.match(/local _K,_I,_F,(\w+)\s+(\w+)=(\w+)\(\)/);
  if (/^[A-Za-z_]\w*=\w+\(\)/.test(body.split('local _K,_I,_F')[1] || '')) {
    // first assignment after decls may be numparams
  }
  const after = (body.split('local _K,_I,_F')[1] || body);
  const pieces = [];
  const re = /do local _n=|(\w+)=\w+\(\)/g;
  let pos = 0;
  const text = after.slice(0, 2000);
  const events = [];
  if (text.includes('if _t==')) events.push({ name: 'constants', i: text.indexOf('if _t==') });
  if (text.includes('_e[')) events.push({ name: 'instructions', i: text.indexOf('_e[') });
  if (text.includes('_f[_i]=')) events.push({ name: 'functions', i: text.indexOf('_f[_i]=') });
  const np2 = text.match(/(\w+)=(\w+)\(\)/);
  if (np2 && text.indexOf(np2[0]) >= 0) events.push({ name: 'numparams', i: text.indexOf(np2[0]) });
  events.sort((a, b) => a.i - b.i);
  const fmt = events.map(e => e.name).filter((v, i, a) => a.indexOf(v) === i);
  if (fmt.length === 4) return fmt;
  return ['instructions', 'constants', 'functions', 'numparams'];
}

function extractOpSlots(src) {
  const m = src.match(/_e\[(\d+)\]=\w+\(\);_e\[(\d+)\]=\w+\(\)/);
  const slots = { enum: 1, A: 2, B: 3, C: 4 };
  if (m) {
    slots.enum = +m[1];
    slots.A = +m[2];
  }
  const m2 = src.match(/_e\[(\d+)\]=\w+\(\);_e\[(\d+)\]=\w+\(\) elseif/);
  return slots;
}

function mapHandlers(src) {
  const map = Object.create(null);
  const re = /if (\w+)<(\d+) then/g;
  const nums = new Set();
  let m;
  while ((m = re.exec(src))) nums.add(+m[2]);
  const instRe = /(\w+)=(\w+)\[(\d+)\]/g;
  return map;
}

function identifyOpcode(code) {
  const s = code.replace(/\s+/g, '');
  if (s.includes('=nil')) return OpCode.LOADNIL;
  if (/stk\[inst\[\d+\]\]=inst\[\d+\]$/.test(s) || /stk\[inst\[\d+\]\]=inst\[\d+\]/.test(s) && !s.includes('env') && !s.includes('~=0') && !s.includes('+') && !s.includes('stk[inst')) {
    if (s.match(/stk\[inst\[\d+\]\]=inst\[\d+\]/) && !s.includes('env[') && !s.includes('~=0')) return OpCode.LOADK;
  }
  if (s.includes('~=0')) return OpCode.LOADBOOL;
  if (s.includes('env[inst') && s.includes(']=stk')) return OpCode.SETGLOBAL;
  if (s.includes('=env[')) return OpCode.GETGLOBAL;
  if (s.includes('={}')) return OpCode.NEWTABLE;
  if (s.includes('=-stk')) return OpCode.UNM;
  if (s.includes('=not ')) return OpCode.NOT;
  if (s.includes('=#stk') || s.includes('=#stk')) return OpCode.LEN;
  if (s.includes('..')) return OpCode.CONCAT;
  if (/^pc=inst\[\d+\]$/.test(s) || /^pc=inst/.test(s)) return OpCode.JMP;
  if (s.includes('doreturnend')) return OpCode.RETURN;
  if (s.includes('return unpack') || s.includes('doreturnstk')) return OpCode.RETURN;
  if (s.includes('-stk[') && s.includes('+2]')) return OpCode.FORPREP;
  if (s.includes('*50')) return OpCode.SETLIST;
  if (s.includes('wrap(') || s.includes('wrap_proto')) return OpCode.CLOSURE;
  if (s.includes('+1]=_t')) return OpCode.SELF;
  if (s.includes('upv[')) return s.includes(']=stk') ? OpCode.SETUPVAL : OpCode.GETUPVAL;
  if (s.includes('_R(') || s.includes('unpack(stk')) return OpCode.CALL;
  if (s.includes('stk[inst') && s.includes('=stk[inst') && !s.includes('+') && !s.includes('[')) return OpCode.MOVE;
  if (/\+/.test(s) && s.includes('stk[')) return OpCode.ADD;
  if (s.includes('*')) return OpCode.MUL;
  if (s.includes('/') && !s.includes('2^')) return OpCode.DIV;
  if (s.includes('%')) return OpCode.MOD;
  if (s.includes('^') && !s.includes('2^')) return OpCode.POW;
  if (s.includes('==')) return OpCode.EQ;
  if (s.includes('<=')) return OpCode.LE;
  if (s.includes('<')) return OpCode.LT;
  if (s.includes('not stk')) return OpCode.TEST;
  return null;
}

function deobfuscate(src, hintCtx) {
  if (!/MoonSec V3/.test(src) && !/protected with MoonSec/.test(src)) {
    if (!hintCtx) {
      // still try
    }
  }
  const encoded = extractEncoded(src);
  const keys = extractKeys(src);
  const bytecodeKey = (hintCtx && hintCtx.bytecodeKey) || keys[0];
  const constantKey = (hintCtx && hintCtx.constantKey) || keys[1] || keys[0];
  if (bytecodeKey == null) throw new Error('could not recover bytecode key');

  const raw = decodeBytes(encoded, bytecodeKey);
  const ctx = hintCtx ? { ...hintCtx } : {};
  ctx.constantKey = constantKey;
  ctx.bytecodeKey = bytecodeKey;
  ctx.protoFormat = ctx.protoFormat || extractProtoFormat(src);
  ctx.constTypes = ctx.constTypes || extractConstTypes(src);
  ctx.opRev = ctx.opRev || invert(ctx.varMap);
  ctx.varMap = ctx.varMap || {};

  let proto;
  try {
    proto = deserializeProto(raw, ctx);
  } catch (e) {
    ctx.protoFormat = ['instructions', 'constants', 'functions', 'numparams'];
    proto = deserializeProto(raw, ctx);
  }

  applyOpRev(proto, ctx.opRev);
  fixJumps(proto);
  return { proto, ctx, raw };
}

function fixJumps(proto) {
  const jumpOps = new Set([OpCode.JMP, OpCode.FORLOOP, OpCode.FORPREP, 'JMP', 'FORLOOP', 'FORPREP']);
  for (const ins of proto.instructions) {
    const op = ins.op;
    if (op === OpCode.JMP || op === OpCode.FORLOOP || op === OpCode.FORPREP) {
      ins.b = ins.b - (ins.pc + 1);
    }
  }
  for (const f of proto.functions) fixJumps(f);
}

function invert(map) {
  const o = Object.create(null);
  if (!map) return o;
  for (const [k, v] of Object.entries(map)) o[v] = k;
  return o;
}

function applyOpRev(proto, opRev) {
  if (!opRev) return;
  const base = (v) => {
    if (!v) return 'UNKNOWN';
    const m = String(v);
    if (m.startsWith('ADD')) return OpCode.ADD;
    if (m.startsWith('SUB')) return OpCode.SUB;
    if (m.startsWith('MUL')) return OpCode.MUL;
    if (m.startsWith('DIV')) return OpCode.DIV;
    if (m.startsWith('MOD')) return OpCode.MOD;
    if (m.startsWith('POW')) return OpCode.POW;
    if (m.startsWith('EQ')) return OpCode.EQ;
    if (m.startsWith('LT')) return OpCode.LT;
    if (m.startsWith('LE')) return OpCode.LE;
    if (m.startsWith('CALL')) return OpCode.CALL;
    if (m.startsWith('RETURN')) return OpCode.RETURN;
    if (m.startsWith('GETTABLE')) return OpCode.GETTABLE;
    if (m.startsWith('SETTABLE')) return OpCode.SETTABLE;
    if (m.startsWith('SELF')) return OpCode.SELF;
    if (m.startsWith('LOADBOOL')) return OpCode.LOADBOOL;
    if (m.startsWith('TEST')) return OpCode.TEST;
    if (m.startsWith('CLOSURE')) return OpCode.CLOSURE;
    if (m.startsWith('SETLIST')) return OpCode.SETLIST;
    if (m.startsWith('VARARG')) return OpCode.VARARG;
    if (m.startsWith('TAIL')) return OpCode.TAILCALL;
    return OpCode[m] || m;
  };
  const walk = (p) => {
    for (const ins of p.instructions) {
      if (ins.opnum !== undefined && opRev[ins.opnum] !== undefined) {
        ins.variant = opRev[ins.opnum];
        ins.op = base(ins.variant);
      }
      if (ins.op === OpCode.EQ || ins.op === OpCode.LT || ins.op === OpCode.LE) {
        const left = ins.isKA ? RKASK + (ins.a - 1) : ins.a;
        const right = ins.isKC ? RKASK + (ins.c - 1) : ins.c;
        ins.a = /N/.test(String(ins.variant || '')) ? 1 : 0;
        ins.b = left;
        ins.c = right;
      }
    }
    for (const f of p.functions) walk(f);
  };
  walk(proto);
}

function disassemble(proto, indent = '') {
  const lines = [];
  lines.push(`${indent}.params ${proto.numParams || 0}  .stack ${proto.maxStack || '?'}  .nups ${(proto.upvalues || []).length}`);
  lines.push(`${indent}.const`);
  proto.constants.forEach((c, i) => {
    let v = c;
    if (typeof c === 'string') v = JSON.stringify(c);
    else if (c === null) v = 'nil';
    lines.push(`${indent}  [${i}] ${v}`);
  });
  lines.push(`${indent}.code`);
  proto.instructions.forEach((ins, i) => {
    const op = ins.op || ins.variant || ins.opnum;
    lines.push(`${indent}  [${i}] ${String(op).padEnd(12)} A=${ins.a} B=${ins.b} C=${ins.c}`);
  });
  proto.functions.forEach((f, i) => {
    lines.push(`${indent}.func ${i}`);
    lines.push(disassemble(f, indent + '  '));
  });
  return lines.join('\n');
}

function reconstruct(proto) {
  return reconstructFn(proto, 0);
}

function reconstructFn(proto, depth) {
  const pad = '  '.repeat(depth);
  const kst = proto.constants;
  const rk = (x) => {
    if (x >= RKASK) {
      const c = kst[x - RKASK];
      if (typeof c === 'string') return JSON.stringify(c);
      if (c === null || c === undefined) return 'nil';
      if (typeof c === 'boolean') return c ? 'true' : 'false';
      return String(c);
    }
    return `r${x}`;
  };
  const lines = [];
  if (depth === 0) lines.push('-- deobfuscated by MoonSec V3 reconstruction');
  const params = [];
  for (let i = 0; i < (proto.numParams || 0); i++) params.push('r' + i);
  if (depth > 0) lines.push(pad + `function (${params.join(', ')})`);
  const inner = depth === 0 ? pad : pad + '  ';
  for (let i = 0; i < proto.instructions.length; i++) {
    const ins = proto.instructions[i];
    const op = ins.op;
    const a = ins.a, b = ins.b, c = ins.c;
    let s = null;
    switch (op) {
      case OpCode.MOVE: s = `r${a} = r${b}`; break;
      case OpCode.LOADK: s = `r${a} = ${rk(typeof b === 'number' && b < 256 ? RKASK + b : b)}`;
        if (typeof proto.constants[b] !== 'undefined' && b < RKASK) s = `r${a} = ${rk(RKASK + b)}`;
        break;
      case OpCode.LOADBOOL: s = `r${a} = ${b ? 'true' : 'false'}`; break;
      case OpCode.LOADNIL: s = `for i=${a},${b} do r_i = nil end`; break;
      case OpCode.GETGLOBAL: s = `r${a} = ${JSON.stringify(kst[b] || kst[b])}`;
        s = `r${a} = _G[${JSON.stringify(kst[b])}]`; break;
      case OpCode.SETGLOBAL: s = `_G[${JSON.stringify(kst[b])}] = r${a}`; break;
      case OpCode.GETTABLE: s = `r${a} = r${b}[${rk(c)}]`; break;
      case OpCode.SETTABLE: s = `r${a}[${rk(b)}] = ${rk(c)}`; break;
      case OpCode.NEWTABLE: s = `r${a} = {}`; break;
      case OpCode.SELF: s = `r${a + 1} = r${b}; r${a} = r${b}[${rk(c)}]`; break;
      case OpCode.ADD: s = `r${a} = ${rk(b)} + ${rk(c)}`; break;
      case OpCode.SUB: s = `r${a} = ${rk(b)} - ${rk(c)}`; break;
      case OpCode.MUL: s = `r${a} = ${rk(b)} * ${rk(c)}`; break;
      case OpCode.DIV: s = `r${a} = ${rk(b)} / ${rk(c)}`; break;
      case OpCode.MOD: s = `r${a} = ${rk(b)} % ${rk(c)}`; break;
      case OpCode.POW: s = `r${a} = ${rk(b)} ^ ${rk(c)}`; break;
      case OpCode.UNM: s = `r${a} = -r${b}`; break;
      case OpCode.NOT: s = `r${a} = not r${b}`; break;
      case OpCode.LEN: s = `r${a} = #r${b}`; break;
      case OpCode.CONCAT: s = `r${a} = r${b} .. ... .. r${c}`; break;
      case OpCode.JMP: s = `goto [${i + 1 + b}]`; break;
      case OpCode.EQ: s = `if (${rk(b)} == ${rk(c)}) ~= ${a} then skip`; break;
      case OpCode.LT: s = `if (${rk(b)} < ${rk(c)}) ~= ${a} then skip`; break;
      case OpCode.LE: s = `if (${rk(b)} <= ${rk(c)}) ~= ${a} then skip`; break;
      case OpCode.TEST: s = `if r${a} ${c ? '' : 'not '}then skip`; break;
      case OpCode.CALL: s = `r${a} = r${a}(...) -- B=${b} C=${c}`; break;
      case OpCode.RETURN: s = b === 1 ? 'return' : `return r${a}.. -- B=${b}`; break;
      case OpCode.FORPREP: s = `for r${a + 3} = r${a}, r${a + 1}, r${a + 2} do -- prep`; break;
      case OpCode.FORLOOP: s = `end -- forloop -> [${i + 1 + b}]`; break;
      case OpCode.TFORLOOP: s = `for ... in r${a} do`; break;
      case OpCode.SETLIST: s = `setlist r${a} n=${b} page=${c}`; break;
      case OpCode.CLOSURE: {
        const fn = proto.functions[b];
        s = `r${a} = ${reconstructFn(fn, depth + 1)}`;
        break;
      }
      case OpCode.GETUPVAL: s = `r${a} = upval[${b}]`; break;
      case OpCode.SETUPVAL: s = `upval[${b}] = r${a}`; break;
      case OpCode.VARARG: s = `r${a}... = ...`; break;
      case OpCode.CLOSE: s = `close r${a}`; break;
      case OpCode.TAILCALL: s = `return r${a}(...)`; break;
      default:
        s = `-- ${op} A=${a} B=${b} C=${c}`;
    }
    lines.push(`${inner}[${i}] ${s}`);
  }
  if (depth > 0) lines.push(pad + 'end');
  return lines.join('\n');
}

module.exports = {
  deobfuscate,
  disassemble,
  reconstruct,
  extractEncoded,
  extractKeys,
};
