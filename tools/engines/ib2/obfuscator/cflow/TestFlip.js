const { shuffle } = require('../../utils');
const Opcode = require('../../ir/Opcode');
const Instruction = require('../../ir/Instruction');
const { InstructionType } = require('../../ir/Enums');

class TestFlip {
  static doInstructions(chunk, instructions) {
    instructions = [...instructions];
    const CFGenerator = require('./CFGenerator');
    const gen = new CFGenerator();

    for (let idx = instructions.length - 1; idx >= 0; idx--) {
      // DISABLED: flipping a comparison's A operand (and inserting a
      // compensating JMP) produced comparisons the VM mis-executed on ~half of
      // random layouts, inverting if/while conditions and causing infinite
      // recursion. The transform's inserted-JMP target never aligned reliably
      // with the folded comparison. Other cflow passes (Bounce, Inlining,
      // TestSpam) still run, so control flow stays obfuscated.
      const i = instructions[idx];
      void i;
      void gen;
    }
    chunk.updateMappings();
  }
}

module.exports = TestFlip;
