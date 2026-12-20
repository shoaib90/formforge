// Lets Node's built-in TypeScript support load this package without a build step.
// The schema sources import siblings without extensions ("./types"), which Node's
// ESM resolver rejects, so retry extensionless relative imports with ".ts".
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    try {
      return nextResolve(specifier, context);
    } catch (error) {
      const relative = specifier.startsWith('./') || specifier.startsWith('../');
      if (relative && !/\.[cm]?[jt]s$/.test(specifier)) return nextResolve(`${specifier}.ts`, context);
      throw error;
    }
  },
});
