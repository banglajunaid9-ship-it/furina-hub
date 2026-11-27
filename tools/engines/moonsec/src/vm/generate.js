'use strict';

const { handlers } = require('./handlers');
const { encodeBytes } = require('../encode');
const { uniqueNames } = require('../util');

function minify(src) {
  return src
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .replace(/ *\n */g, '\n')
    .replace(/\n/g, ' ')
    .replace(/ +/g, ' ')
    .replace(/ ([,;(){}\[\]])/g, '$1')
    .replace(/([,;(){}\[\]]) /g, '$1')
    .trim();
}

function ifTree(list, enumName) {
  if (list.length === 0) return 'do end';
  if (list.length === 1) return list[0].code;
  if (list.length === 2) {
    return `if ${enumName}<${list[1].num} then ${list[0].code} else ${list[1].code} end`;
  }
  const mid = Math.floor(list.length / 2);
  const pivot = list[mid].num;
  const left = list.filter(x => x.num < pivot);
  const right = list.filter(x => x.num >= pivot);
  if (!left.length) return ifTree(right, enumName);
  if (!right.length) return ifTree(left, enumName);
  return `if ${enumName}<${pivot} then ${ifTree(left, enumName)} else ${ifTree(right, enumName)} end`;
}

function luaBin(str) {
  let o = '"';
  for (let i = 0; i < str.length; i++) o += '\\' + str.charCodeAt(i);
  return o + '"';
}

function luaDQuote(str) {
  return '"' + String(str).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function key8(rng) {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let s = '';
  for (let i = 0; i < 8; i++) s += chars[rng.int(chars.length)];
  return s;
}

function packConstBlob(entries) {
  const buf = [];
  const pushS = (s) => {
    buf.push(s.length);
    for (let i = 0; i < s.length; i++) buf.push(s.charCodeAt(i));
  };
  for (const e of entries) {
    buf.push(e.control);
    pushS(e.names[0]);
    if (e.control === 0) pushS(e.names[1]);
    for (let i = 0; i < 8; i++) buf.push(e.key.charCodeAt(i));
  }
  buf.push(5);
  return String.fromCharCode(...buf);
}

function bitDispatcher() {
  return `function(e,n,l,d,t,o)
if e<=3 then
if e>=2 then
if e>2 then
do return n(1),n(4,t,d,l,n),n(5,t,d,l) end
else
do return 16777216,65536,256 end
end
else
if 0~=e then
do return n(1),n(4,t,d,l,n),n(5,t,d,l) end
else
do return function(l,e,n)
if n then local e=(l/2^(e-1))%2^((n-1)-(e-1)+1);return e-e%1
else local e=2^(e-1);return(l%(e+e)>=e)and 1 or 0 end
end end
end
end
else
if 6<=e then
if 7<=e then
if e~=8 then
do return setmetatable({},{['__\\99\\97\\108\\108']=function(e,l,d,t,n)
if n then return e[n] elseif t then return e else e[l]=d end
end}) end
else
do return l(e,nil,l) end
end
else
do return t[l] end
end
else
if 5>e then
local e=d
local f,a,t=t(2)
do return function()
local n,l,d,o=n(l,e(e,e),e(e,e)+3)
e(4)
return(o*f)+(d*a)+(l*t)+n
end end
else
local e=d
do return function()
local n=n(l,e(e,e),e(e,e))
e(1)
return n
end end
end
end
end
end`;
}

function generateVM(bytecode, ctx) {
  const rng = ctx.rng;
  const names = uniqueNames(rng, 120, new Set([
    'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
    'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true',
    'until', 'while', 'string', 'table', 'math', 'select', 'unpack', 'pairs',
    'ipairs', 'next', 'type', 'getfenv', 'setfenv', 'setmetatable', 'getmetatable',
    'rawget', 'rawset', 'pcall', 'xpcall', 'tostring', 'tonumber', '_G', '_ENV',
    'game', 'workspace', 'script', 'wait', 'spawn', 'tick', 'time', 'print',
    'OP_ENUM', 'OP_A', 'OP_B', 'OP_C', 'wrap_proto', 'proto', 'upv', 'env',
    'insts', 'protos', 'params', '_R', 'pc', 'top', 'vararg', 'args', 'pcount',
    'lupv', 'stk', 'varargz', 'inst', 'enum', 'wrapper',
  ]));
  const take = () => names.pop();

  const n = {
    stk: take(), inst: take(), pc: take(), env: take(), upv: take(),
    unpack: take(), top: take(), protos: take(), wrap: take(),
    insts: take(), lupv: take(), vararg: take(), varargz: take(),
    _R: take(), insert: take(),
  };

  const enumN = take();
  const decodeN = take();
  const desN = take();
  const gbitN = take();
  const g8 = take();
  const g16 = take();
  const g32 = take();
  const gflt = take();
  const posN = take();
  const bcN = take();
  const charN = take();
  const byteN = take();
  const subN = take();
  const concatN = take();
  const ldexpN = take();
  const paramsN = take();
  const argsN = take();
  const pcountN = take();
  const watermark = take();
  const bitN = take();
  const getfN = take();
  const protoN = take();
  const tabN = take();
  const decConstN = take();
  const packedN = take();
  const dummyA = take();
  const opEnum = take();
  const opA = take();
  const opB = take();
  const opC = take();
  const ckN = take();
  const bkN = take();
  const pad1 = take();
  const stN = take();
  const dummies = Array.from({ length: 8 }, () => take());
  const dummy9 = take();
  const trapN = take();
  const wrapFn = n.wrap;

  const kChar = key8(rng), kByte = key8(rng), kSub = key8(rng);
  const kConcat = key8(rng), kInsert = key8(rng), kTonum = key8(rng);
  const kLdexp = key8(rng), kUnpack = key8(rng);

  const blob = packConstBlob([
    { control: 4, names: ['tonumber'], key: kTonum },
    { control: 0, names: ['string', 'char'], key: kChar },
    { control: 0, names: ['string', 'byte'], key: kByte },
    { control: 0, names: ['string', 'sub'], key: kSub },
    { control: 0, names: ['table', 'concat'], key: kConcat },
    { control: 0, names: ['table', 'insert'], key: kInsert },
    { control: 0, names: ['math', 'ldexp'], key: kLdexp },
    { control: 4, names: ['unpack'], key: kUnpack },
  ]);

  const H = handlers({ ...n, wrap: wrapFn });
  const used = [...ctx.usedVariants];
  const items = used.map(v => ({
    num: ctx.varMap[v],
    code: (H[v] || 'do end')
      .replace(/OP_A/g, opA)
      .replace(/OP_B/g, opB)
      .replace(/OP_C/g, opC)
      .replace(/OP_ENUM/g, opEnum),
  })).filter(x => x.num !== undefined).sort((a, b) => a.num - b.num);

  const tree = ifTree(items, enumN);
  const encoded = encodeBytes(bytecode, ctx.bytecodeKey, ctx.alphabet);
  const encLit = luaDQuote(encoded);
  const ct = ctx.constTypes;
  const seed = rng.range(1000, 30000);
  const cfLimit = rng.range(180, 400);

  const gbitDef = `${gbitN}=function(b,s,e) if e then local r=(b/2^(s-1))%2^((e-1)-(s-1)+1);return r-r%1 else local p=2^(s-1);return (b%(p+p)>=p) and 1 or 0 end end`;
  const bit = (src, a, b) => `${gbitN}(${src},${a},${b})`;

  const readStr =
    `local _l=${g32}();local _s=${subN}(${bcN},${posN},${posN}+_l-1);${posN}=${posN}+_l;` +
    `if #_s>1 and ${byteN}(_s,1)>127 then local _o={};for _j=2,#_s do _o[_j-1]=${charN}((${byteN}(_s,_j)+${ckN})%256) end;_v=${concatN}(_o) else _v=_s end`;

  const stepCode = {
    numparams: `${paramsN}=${g8}()`,
    constants: [
      `local _nc=${g32}()`,
      `local _K={}`,
      `for _i=1,_nc do`,
      `local _t=${g8}()`,
      `local _v=nil`,
      `if _t==${ct.boolean} then _v=(${g8}()~=#{}) elseif _t==${ct.number} then _v=${gflt}() elseif _t==${ct.string} then ${readStr} else _v=nil end`,
      `_K[_i]=_v`,
      `end`,
    ].join(' '),
    instructions: [
      `local _ni=${g32}()`,
      `local _I={}`,
      `for _i=1,_ni do`,
      `local _d=${g8}()`,
      `if ${bit('_d', 1, 1)}==0 then local _ty=${bit('_d', 2, 3)};local _m=${bit('_d', 4, 6)};local _e={};_e[${opEnum}]=${g16}();_e[${opA}]=${g16}();if _ty==0 then _e[${opB}]=${g16}();_e[${opC}]=${g16}() elseif _ty==1 then _e[${opB}]=${g32}() elseif _ty==2 then _e[${opB}]=${g32}()-65536 elseif _ty==3 then _e[${opB}]=${g32}()-65536;_e[${opC}]=${g16}() end;if ${bit('_m', 1, 1)}==1 then _e[${opA}]=_K[_e[${opA}]] end;if ${bit('_m', 2, 2)}==1 then _e[${opB}]=_K[_e[${opB}]] end;if ${bit('_m', 3, 3)}==1 then _e[${opC}]=_K[_e[${opC}]] end;_I[#_I+1]=_e end`,
      `end`,
    ].join(' '),
    functions: [
      `local _nf=${g32}()`,
      `local _F={}`,
      `for _i=1,_nf do`,
      `_F[_i]=${desN}()`,
      `end`,
    ].join(' '),
  };

  const desBody = ctx.protoFormat.map(s => stepCode[s]).join(' ');
  const dummyFns = dummies.map(d => `local function ${d}(_x) return _x end`).join('\n');

  const body = `
([[This file was protected with MoonSec V3 by Federal#9999]]):gsub('.+', (function(a) ${watermark}=a; end));
return(function(${bitN},...)
local ${tabN};local ${decConstN};local ${packedN};local ${dummyA};local ${getfN};local _str;
local e=${seed};local n=0;local l={};
while n<${cfLimit} do
n=n+1;
e=(e*584)%43127;
if n==1 then _str=string;
elseif n==2 then ${tabN}={};
elseif n==3 then ${dummyA}=tonumber;
elseif n==4 then ${packedN}=${luaBin(blob)};
elseif n==5 then ${getfN}=getfenv and getfenv();
elseif n==6 then ${getfN}=(not ${getfN})and _ENV or ${getfN};
elseif n==7 then ${decConstN}=function(d)
local e=0x01;
local l=function(n)e=e+n;return d:sub(e-n,e-0x01)end;
while true do
local n=l(0x01);
if(n=="\\5")then break end;
local e=_str.byte(l(0x01));
local e=l(e);
if n=="\\4" then e=${getfN}[e]
elseif n=="\\0" then local m=l(_str.byte(l(0x01)));e=${getfN}[e][m]end;
local k=l(0x08);
${tabN}[k]=e;
end
end;
end
end
${decConstN}(${packedN});
local ${charN}=${tabN}.${kChar} or string.char;
local ${byteN}=${tabN}.${kByte} or string.byte;
local ${subN}=${tabN}.${kSub} or string.sub;
local ${concatN}=${tabN}.${kConcat} or table.concat;
local ${n.insert}=${tabN}.${kInsert} or table.insert;
local ${n.unpack}=unpack or table.unpack;
local ${ldexpN}=${tabN}.${kLdexp} or math.ldexp;
local ${n.env}=${getfN};
local ${opEnum}=1;local ${opA}=2;local ${opB}=3;local ${opC}=4;
local ${decodeN}=(function(a,d)
local r,l=0x01,0x10;
local n={{},{},{}};
local t=-0x01;
local e=0x01;
local f=a;
while true do
n[0x03][${subN}(d,e,(function()e=r+e;return e-0x01 end)())]=(function()t=t+0x01;return t end)();
if t==(0x0f)then t="";l=0x000;break;end
end;
local t=#d;
while e<t+0x01 do
n[0x02][l]=${subN}(d,e,(function()e=r+e;return e-0x01 end)());
l=l+0x01;
if l%0x02==0x00 then
l=0x00;
n[0x01][#n[0x01]+1]=${charN}(((((n[0x03][n[0x02][0x00]]or 0x00)*0x10)+(n[0x03][n[0x02][0x01]]or 0x00)+f)%0x100));
f=a+f;
end
end
return ${concatN}(n[0x01]);
end);
local ${ckN}=(${ctx.constantKey}+(function()return 0 end)());
local ${bkN}=(${ctx.bytecodeKey}+(function()return 0 end)());
local ${bcN}=${decodeN}(${bkN},${encLit});
local ${gbitN};
${gbitDef};
local ${posN}=1;
local ${g8}=function()
local x=${byteN}(${bcN},${posN},${posN});${posN}=${posN}+1;return x
end;
local ${g16}=function()
local a,b=${byteN}(${bcN},${posN},${posN}+1);${posN}=${posN}+2;local n=a+b*256;if n>=32768 then n=n-65536 end;return n
end;
local ${g32}=function()
local a,b,c,d=${byteN}(${bcN},${posN},${posN}+3);${posN}=${posN}+4;local n=a+b*256+c*65536+d*16777216;if n>=2147483648 then n=n-4294967296 end;return n
end;
local ${gflt}=function()
local L=${g32}();if L<0 then L=L+4294967296 end;
local R=${g32}();if R<0 then R=R+4294967296 end;
local N=1;
local M=(${gbitN}(R,1,20)*(2^32))+L;
local E=${gbitN}(R,21,31);
local S=((-1)^${gbitN}(R,32));
if E==0 then if M==0 then return S*0 else E=1;N=0 end elseif E==2047 then return(M==0)and(S*(1/0))or(S*(0/0))end;
return ${ldexpN}(S,E-1023)*(N+(M/(2^52)))
end;
${dummyFns}
local function ${desN}()
local ${paramsN}
${desBody}
return{_I,_F,${paramsN} or 0,_K}
end
local function ${dummy9}(l,e,n) local t=e;local t=n;return l end
local function ${wrapFn}(${protoN},${n.upv},${n.env})
${n.upv}=${n.upv} or {};
${n.env}=${n.env} or ${getfN};
local function wrapper(...)
local ${n.insts},${n.protos},${paramsN},${pad1},${n._R},${n.pc},${n.top},${n.vararg},${argsN},${pcountN},${n.lupv},${n.stk};
local ${stN}=0;
local ${n.varargz};
local ${n.inst};
local ${enumN};
while-1<${stN} do
if ${stN}<=2 then
if 0>=${stN} then
${n.insts}=${protoN}[1];
${n.protos}=${protoN}[2];
${stN}=${stN}+1;
else
${paramsN}=${protoN}[3];
${n._R}=function(...)return{...},select('#',...)end;
${stN}=${stN}+1;
end
else
if ${stN}<=4 then
if ${stN}==3 then
${n.pc}=1;
${n.top}=0;
${n.vararg}={};
${stN}=${stN}+1;
else
${argsN}={...};
${pcountN}=select('#',...);
${n.lupv}={};
${n.stk}=${bitN}(7);
${stN}=${stN}+1;
end
else
${n.varargz}=${pcountN}-${paramsN};
if ${n.varargz}<0 then ${n.varargz}=0 end;
${stN}=-1;
end
end
end
for _i=0,${paramsN}-1 do ${n.stk}[_i]=${argsN}[_i+1]end;
for _i=${paramsN}+1,${pcountN} do ${n.vararg}[_i-${paramsN}]=${argsN}[_i]end;
local function ${trapN}(...)while true do end end
while true do
${n.inst}=${n.insts}[${n.pc}];
${enumN}=${n.inst}[${opEnum}];
${tree}
${n.pc}=${n.pc}+1;
end
end
return wrapper
end
return ${wrapFn}(${desN}())(...)
end)((${bitDispatcher()}),...)
`;

  return minify(body);
}

module.exports = { generateVM, minify };
