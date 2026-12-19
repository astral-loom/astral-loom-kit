import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(root, 'src', 'index.ts');

const program = ts.createProgram([entry], {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Node10,
  strict: true,
  skipLibCheck: true,
  esModuleInterop: true,
  types: ['node'],
});

const checker = program.getTypeChecker();
const sourceFile = program.getSourceFile(entry);
if (!sourceFile) {
  console.error(`Cannot find entry file: ${entry}`);
  process.exit(1);
}

const moduleSymbol = checker.getSymbolAtLocation(sourceFile);
if (!moduleSymbol) {
  console.error(`Cannot read module symbols from: ${entry}`);
  process.exit(1);
}

const exported = checker.getExportsOfModule(moduleSymbol);
const scopedFiles = new Set([
  'src/accounts/hd.ts',
  'src/sep/sep38.ts',
  'src/soroban/footprint-diff.ts',
]);
const seen = new Set();
const checked = new Set();
const failures = [];

for (const symbol of exported) {
  let target = symbol;
  if (symbol.flags & ts.SymbolFlags.Alias) {
    try {
      target = checker.getAliasedSymbol(symbol);
    } catch {
      target = symbol;
    }
  }

  const name = symbol.getName();
  if (seen.has(name)) continue;
  seen.add(name);

  const declaration = target.valueDeclaration ?? target.declarations?.[0];
  if (!declaration) continue;
  const relativeFile = path.relative(root, declaration.getSourceFile().fileName).split(path.sep).join('/');
  if (!scopedFiles.has(relativeFile)) continue;
  checked.add(name);

  const flags = target.flags;
  const isFunction = (flags & ts.SymbolFlags.Function) !== 0 || ts.isFunctionDeclaration(declaration);
  const isClass = (flags & ts.SymbolFlags.Class) !== 0 || ts.isClassDeclaration(declaration);
  const isVariable = (flags & ts.SymbolFlags.Variable) !== 0 || ts.isVariableDeclaration(declaration);
  const isEnum = (flags & ts.SymbolFlags.RegularEnum) !== 0 || ts.isEnumDeclaration(declaration);

  const description = ts.displayPartsToString(target.getDocumentationComment(checker)).trim();
  const tags = target.getJsDocTags(checker).map((tag) => tag.name);

  if (!description) {
    failures.push(`${name}: missing JSDoc description`);
  }

  if ((isFunction || isClass || isVariable || isEnum) && !tags.includes('example')) {
    failures.push(`${name}: missing @example block`);
  }
}

if (failures.length > 0) {
  console.error('JSDoc check failed for public exports from src/index.ts:');
  for (const failure of failures) {
    console.error(`  - ${failure}`);
  }
  process.exit(1);
}

console.log(`JSDoc check passed for ${checked.size} scoped public exports from src/index.ts.`);
