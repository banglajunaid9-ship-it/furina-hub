'use strict';

const { OpCode, RKASK } = require('../bytecode/opcodes');

function variantOf(ins) {
  const op = ins.op;
  const bK = ins.b >= RKASK;
  const cK = ins.c >= RKASK;
  const invert = ins.invert !== undefined ? ins.invert : 0;
  const leftK = ins.fusedCmp ? ins.a >= RKASK : bK;
  const rightK = ins.fusedCmp ? ins.c >= RKASK : cK;

  switch (op) {
    case OpCode.LOADBOOL: return ins.c ? 'LOADBOOLC' : 'LOADBOOL';
    case OpCode.GETTABLE: return cK ? 'GETTABLEK' : 'GETTABLE';
    case OpCode.SETTABLE:
      if (bK && cK) return 'SETTABLEKK';
      if (bK) return 'SETTABLEKR';
      if (cK) return 'SETTABLEK';
      return 'SETTABLE';
    case OpCode.SELF: return cK ? 'SELFK' : 'SELF';
    case OpCode.ADD:
    case OpCode.SUB:
    case OpCode.MUL:
    case OpCode.DIV:
    case OpCode.MOD:
    case OpCode.POW: {
      if (bK && cK) return op + 'KK';
      if (bK) return op + 'KR';
      if (cK) return op + 'RK';
      return op + 'RR';
    }
    case OpCode.EQ:
    case OpCode.LT:
    case OpCode.LE: {
      const inv = invert ? 'N' : 'P';
      if (leftK && rightK) return op + inv + 'KK';
      if (leftK) return op + inv + 'KR';
      if (rightK) return op + inv + 'RK';
      return op + inv + 'RR';
    }
    case OpCode.TEST: return ins.c ? 'TESTC' : 'TEST';
    case OpCode.CALL: {
      if (ins.b === 1 && ins.c === 1) return 'CALL00';
      if (ins.b === 1 && ins.c === 2) return 'CALL01';
      if (ins.b === 2 && ins.c === 1) return 'CALL10';
      if (ins.b === 2 && ins.c === 2) return 'CALL11';
      return 'CALL';
    }
    case OpCode.RETURN:
      if (ins.b === 1) return 'RETURN0';
      if (ins.b === 2) return 'RETURN1';
      return 'RETURN';
    case OpCode.CLOSURE: return 'CLOSURE';
    case OpCode.SETLIST: return ins.b === 0 ? 'SETLISTV' : 'SETLIST';
    case OpCode.VARARG: return ins.b === 0 ? 'VARARGV' : 'VARARG';
    case OpCode.TAILCALL: return 'TAILCALL';
    default: return op;
  }
}

function handlers(n) {
  const S = n.stk, I = n.inst, P = n.pc, E = n.env, U = n.upv;
  const W = n.wrap, R = n.protos, UN = n.unpack, T = n.top, RR = n._R;
  const IA = `${I}[OP_A]`, IB = `${I}[OP_B]`, IC = `${I}[OP_C]`;
  const sA = `${S}[${IA}]`, sB = `${S}[${IB}]`, sC = `${S}[${IC}]`;

  const H = {
    MOVE: `${sA}=${sB}`,
    LOADK: `${S}(${IA},${IB})`,
    LOADBOOL: `${sA}=${IB}~=0`,
    LOADBOOLC: `${sA}=${IB}~=0;${P}=${P}+1`,
    LOADNIL: `for _i=${IA},${IB} do ${S}[_i]=nil end`,
    GETUPVAL: `${sA}=${U}[${IB}]`,
    GETGLOBAL: `${sA}=${E}[${IB}]`,
    GETTABLE: `${sA}=${sB}[${sC}]`,
    GETTABLEK: `${sA}=${sB}[${IC}]`,
    SETGLOBAL: `${E}[${IB}]=${sA}`,
    SETUPVAL: `${U}[${IB}]=${sA}`,
    SETTABLE: `${sA}[${sB}]=${sC}`,
    SETTABLEK: `${sA}[${sB}]=${IC}`,
    SETTABLEKR: `${sA}[${IB}]=${sC}`,
    SETTABLEKK: `${sA}[${IB}]=${IC}`,
    NEWTABLE: `${sA}={}`,
    SELF: `do local _a=${IA};local _t=${sB};${S}[_a+1]=_t;${S}[_a]=_t[${sC}] end`,
    SELFK: `do local _a=${IA};local _t=${sB};${S}[_a+1]=_t;${S}[_a]=_t[${IC}] end`,
    UNM: `${sA}=-${sB}`,
    NOT: `${sA}=not ${sB}`,
    LEN: `${sA}=#${sB}`,
    CONCAT: `do local _b=${IB};local _s=${S}[_b];for _i=_b+1,${IC} do _s=_s..${S}[_i] end;${sA}=_s end`,
    JMP: `${P}=${IB}`,
    TEST: `if ${sA} then ${P}=${P}+1 else ${P}=${IB} end`,
    TESTC: `if not ${sA} then ${P}=${P}+1 else ${P}=${IB} end`,
    TESTSET: `do local _3=${sC};if _3 then ${P}=${P}+1 else ${sA}=_3;${P}=${IB} end end`,
    CALL00: `${sA}()`,
    CALL01: `do local _a=${IA};${S}[_a]=${S}[_a]() end`,
    CALL10: `${sA}(${S}[${IA}+1])`,
    CALL11: `do local _a=${IA};${S}[_a]=${S}[_a](${S}[_a+1]) end`,
    CALL: `do local _a=${IA};local _b=${IB};local _c=${IC};local _vals,_n=${RR}(${S}[_a](${UN}(${S},_a+1,_b==0 and ${T} or (_a+_b-1))));if _c==0 then ${T}=_a+_n-1;for _i=1,_n do ${S}[_a+_i-1]=_vals[_i] end elseif _c~=1 then for _i=1,_c-1 do ${S}[_a+_i-1]=_vals[_i] end end end`,
    TAILCALL: `do local _a=${IA};local _b=${IB};do return ${S}[_a](${UN}(${S},_a+1,_b==0 and ${T} or (_a+_b-1))) end end`,
    RETURN0: `do return end`,
    RETURN1: `do return ${sA} end`,
    RETURN: `do local _a=${IA};local _b=${IB};if _b==1 then do return end elseif _b==0 then do return ${UN}(${S},_a,${T}) end else do return ${UN}(${S},_a,_a+_b-2) end end end`,
    FORLOOP: `do local _a=${IA};local _s=${S}[_a+2];local _i=${S}[_a]+_s;${S}[_a]=_i;if _s>0 then if _i<=${S}[_a+1] then ${P}=${IB};${S}[_a+3]=_i end elseif _i>=${S}[_a+1] then ${P}=${IB};${S}[_a+3]=_i end end`,
    FORPREP: `do local _a=${IA};${S}[_a]=${S}[_a]-${S}[_a+2];${P}=${IB} end`,
    TFORLOOP: `do local _a=${IA};local _c=${IC};local _s=_a+2;local _r={${S}[_a](${S}[_a+1],${S}[_s])};for _i=1,_c do ${S}[_s+_i]=_r[_i] end;local _x=_r[1];if _x then ${S}[_s]=_x;${P}=${IB} else ${P}=${P}+1 end end`,
    SETLIST: `do local _a=${IA};local _b=${IB};local _c=${IC};local _t=${S}[_a];local _base=(_c-1)*50;for _i=1,_b do _t[_base+_i]=${S}[_a+_i] end end`,
    SETLISTV: `do local _a=${IA};local _c=${IC};local _t=${S}[_a];local _base=(_c-1)*50;local _n=${T}-_a;for _i=1,_n do _t[_base+_i]=${S}[_a+_i] end end`,
    CLOSE: `do end`,
    // NOTE: proto index is 1-based in the VM's _F table but 0-based in the
    // opcode operand, hence +1 (fix). Upvalues are still passed as nil — MoonSec
    // discards the upvalue pseudo-instructions at serialize time, so closures that
    // capture variables (and therefore recursion) don't work. Fixing that needs a
    // serialize/VM redesign; this engine is NOT wired into the protector.
    CLOSURE: `${sA}=${W}(${R}[${IB}+1],nil,${E})`,
    VARARG: `do local _a=${IA};local _b=${IB};for _i=0,_b-2 do ${S}[_a+_i]=${n.vararg}[_i+1] end end`,
    VARARGV: `do local _a=${IA};${T}=_a+${n.varargz}-1;for _i=0,${n.varargz}-1 do ${S}[_a+_i]=${n.vararg}[_i+1] end end`,
  };

  const arith = { ADD: '+', SUB: '-', MUL: '*', DIV: '/', MOD: '%', POW: '^' };
  for (const [op, sym] of Object.entries(arith)) {
    H[op + 'RR'] = `${sA}=${sB}${sym}${sC}`;
    H[op + 'RK'] = `${sA}=${sB}${sym}${IC}`;
    H[op + 'KR'] = `${sA}=${IB}${sym}${sC}`;
    H[op + 'KK'] = `${sA}=${IB}${sym}${IC}`;
  }

  function cmp(op, l, r, inv) {
    const rel = op === 'EQ' ? (inv ? '~=' : '==') : op === 'LT' ? '<' : '<=';
    if (!inv || op === 'EQ') {
      return `if ${l}${rel}${r} then ${P}=${P}+1 else ${P}=${IB} end`;
    }
    return `if ${l}${rel}${r} then ${P}=${IB} else ${P}=${P}+1 end`;
  }
  for (const op of ['EQ', 'LT', 'LE']) {
    H[op + 'PRR'] = cmp(op, sA, sC, false);
    H[op + 'PRK'] = cmp(op, sA, IC, false);
    H[op + 'PKR'] = cmp(op, IA, sC, false);
    H[op + 'PKK'] = cmp(op, IA, IC, false);
    H[op + 'NRR'] = cmp(op, sA, sC, true);
    H[op + 'NRK'] = cmp(op, sA, IC, true);
    H[op + 'NKR'] = cmp(op, IA, sC, true);
    H[op + 'NKK'] = cmp(op, IA, IC, true);
  }
  return H;
}

function collectVariants(proto, set = new Set()) {
  for (const ins of proto.instructions) {
    if (ins.upval) continue;
    set.add(variantOf(ins));
  }
  for (const f of proto.functions) collectVariants(f, set);
  return set;
}

function remapVariants(proto) {
  for (const ins of proto.instructions) {
    if (ins.upval) { ins.variant = ins.op; continue; }
    ins.variant = variantOf(ins);
  }
  for (const f of proto.functions) remapVariants(f);
}

module.exports = { variantOf, handlers, collectVariants, remapVariants };
