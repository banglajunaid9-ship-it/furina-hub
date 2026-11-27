const Opcode = require('../../ir/Opcode');
const { InstructionType, InstructionConstantMask } = require('../../ir/Enums');

class OpVarArg {
  constructor() { this.VIndex = 0; }
  isInstruction(instruction) {
    return instruction.opCode === Opcode.VarArg && instruction.B > 2;
  }
  getObfuscated(context) {
    return "local A=Inst[OP_A];for Idx=0,Inst[OP_B]-2 do Stk[A+Idx]=Vararg[Idx];end;";
  }
}

class OpVarArgB0 {
  constructor() { this.VIndex = 0; }
  isInstruction(instruction) {
    return instruction.opCode === Opcode.VarArg && instruction.B === 0;
  }
  getObfuscated(context) {
    // VARARG with B=0 copies ALL varargs to R(A).. and sets the stack top.
    // Original copied 0..Varargsz (one extra nil) and never set Top, so a
    // following `return ...`, `{...}` or call read a stale Top. Vararg holds
    // indices 0..Varargsz-1; last valid slot is A+Varargsz-1 (matches the
    // Top = Limit+A-1 convention the CALL opcodes use).
    return "local A=Inst[OP_A];Top=A+Varargsz-1;for Idx=0,Varargsz-1 do Stk[A+Idx]=Vararg[Idx];end;";
  }
}

module.exports = { OpVarArg, OpVarArgB0 };
