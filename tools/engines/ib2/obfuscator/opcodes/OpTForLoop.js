const Opcode = require('../../ir/Opcode');
const { InstructionType, InstructionConstantMask } = require('../../ir/Enums');

class OpTForLoop {
  constructor() { this.VIndex = 0; }
  isInstruction(instruction) {
    return instruction.opCode === Opcode.TForLoop;
  }
  getObfuscated(context) {
    // Lua 5.1 TFORLOOP A _ C:
    //   R(A+3..A+2+C) := R(A)(R(A+1), R(A+2))     -- iterator(state, control)
    //   if R(A+3) ~= nil then R(A+2) := R(A+3) else pc++ (skip the trailing JMP)
    // The original swapped the call to state(iterator) and mangled the result
    // copy, so pairs/ipairs tried to call the state table.
    return "local A=Inst[OP_A];local R={Stk[A](Stk[A+1],Stk[A+2])};for Idx=1,Inst[OP_C] do Stk[A+2+Idx]=R[Idx];end;if Stk[A+3]~=nil then Stk[A+2]=Stk[A+3] else InstrPoint=InstrPoint+1 end;";
  }
}

module.exports = { OpTForLoop };
