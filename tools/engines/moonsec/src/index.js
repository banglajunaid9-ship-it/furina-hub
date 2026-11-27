'use strict';

module.exports = {
  obfuscate: require('./obfuscate').obfuscate,
  deobfuscate: require('./deobfuscator').deobfuscate,
  disassemble: require('./deobfuscator').disassemble,
  reconstruct: require('./deobfuscator').reconstruct,
  parse: require('./lua/parser').parse,
  compile: require('./lua/compiler').compile,
  interpret: require('./interpret').interpret,
};
