// Allows node --test to load the project's TypeScript sources with the same
// extensionless / @/ import resolution that Next.js uses, without a bundler.
import { register } from 'node:module';

const hook = `
export async function resolve(specifier, context, next) {
  if (specifier === 'next/server') return next('next/server.js', context);
  if (specifier.startsWith('.') && !/\\.(ts|tsx|js|mjs|cjs|json)$/.test(specifier)) {
    return next(specifier + '.ts', context);
  }
  if (specifier.startsWith('@/')) {
    return next(new URL('src/' + specifier.slice(2) + '.ts', 'file:///' + process.cwd().replace(/\\\\/g, '/') + '/').href, context);
  }
  return next(specifier, context);
}
`;
register('data:text/javascript,' + encodeURIComponent(hook));
