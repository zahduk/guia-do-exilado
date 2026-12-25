// Test-only: compiles the app's .ts files with TypeScript instead of only stripping the types. Needed where a file imports an
// interface without `type`: stripping keeps that import, and it fails because nothing exports the name.
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const compilerOptions = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, experimentalDecorators: true };

// Call it after installTsHarness, which still resolves the imports and the stand-ins.
export function transpileTs() {
  registerHooks({
    load(url, ctx, next) {
      if (!url.startsWith('file:') || !url.endsWith('.ts')) return next(url, ctx);
      const fileName = fileURLToPath(url);
      const { outputText } = ts.transpileModule(fs.readFileSync(fileName, 'utf8'), { fileName, compilerOptions });
      return { format: 'module', source: outputText, shortCircuit: true };
    },
  });
}
