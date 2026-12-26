// The app imports without the .ts extension: the hook has to be there before the engine loads.
import path from 'node:path';
import { registerHooks } from 'node:module';

registerHooks({
  resolve: (spec, ctx, next) => (/^\.\.?\//.test(spec) && !path.extname(spec) && ctx.parentURL?.endsWith('.ts') ? next(spec + '.ts', ctx) : next(spec, ctx)),
});
export const E = await import('../../renderer/src/web/craft/craft-engine.ts');
