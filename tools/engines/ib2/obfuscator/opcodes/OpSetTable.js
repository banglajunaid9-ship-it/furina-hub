const Opcode = require('../../ir/Opcode');
const { InstructionType, InstructionConstantMask } = require('../../ir/Enums');

// Lua 5.1 SETTABLE:  R(A)[RK(B)] := RK(C)
// A is always the table register; BOTH B (key) and C (value) are RK, so there
// are four variants, exactly like the arithmetic opcodes (see OpAdd.js).
// The original pack shipped only two variants and scrambled the roles
// (Stk[B][Stk[C]]=Stk[A]); that broke every `t[k]=v` where the key was a
// constant. Fixed to the Lua spec below.

class OpSetTable { // B register, C register
  constructor() { this.VIndex = 0; }
  isInstruction(instruction) {
    return instruction.opCode === Opcode.SetTable && instruction.B <= 255 && instruction.C <= 255;
  }
  getObfuscated(context) {
    return 'Stk[Inst[OP_A]][Stk[Inst[OP_B]]]=Stk[Inst[OP_C]];';
  }
}

class OpSetTableB { // B constant, C register
  constructor() { this.VIndex = 0; }
  isInstruction(instruction) {
    return instruction.opCode === Opcode.SetTable && instruction.B > 255 && instruction.C <= 255;
  }
  getObfuscated(context) {
    return 'Stk[Inst[OP_A]][Inst[OP_B]]=Stk[Inst[OP_C]];';
  }
  mutate(instruction) {
    instruction.B -= 255;
    instruction.constantMask |= InstructionConstantMask.RB;
  }
}

class OpSetTableC { // B register, C constant
  constructor() { this.VIndex = 0; }
  isInstruction(instruction) {
    return instruction.opCode === Opcode.SetTable && instruction.B <= 255 && instruction.C > 255;
  }
  getObfuscated(context) {
    return 'Stk[Inst[OP_A]][Stk[Inst[OP_B]]]=Inst[OP_C];';
  }
  mutate(instruction) {
    instruction.C -= 255;
    instruction.constantMask |= InstructionConstantMask.RC;
  }
}

class OpSetTableBC { // B constant, C constant
  constructor() { this.VIndex = 0; }
  isInstruction(instruction) {
    return instruction.opCode === Opcode.SetTable && instruction.B > 255 && instruction.C > 255;
  }
  getObfuscated(context) {
    return 'Stk[Inst[OP_A]][Inst[OP_B]]=Inst[OP_C];';
  }
  mutate(instruction) {
    instruction.B -= 255;
    instruction.C -= 255;
    instruction.constantMask |= InstructionConstantMask.RB | InstructionConstantMask.RC;
  }
}

module.exports = { OpSetTable, OpSetTableB, OpSetTableC, OpSetTableBC };
