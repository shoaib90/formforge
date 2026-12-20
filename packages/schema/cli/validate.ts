/**
 * JSON-in, JSON-out bridge to the schema validator, so non-TypeScript callers (the
 * Python agent) check configs against the same rules as the builder and renderer.
 *
 *   echo '{"config": {...}, "extraFieldTypes": []}' | node --experimental-strip-types \
 *     --import ./packages/schema/cli/resolve-ts.mjs packages/schema/cli/validate.ts
 *
 * Prints {"ok": boolean, "issues": SchemaIssue[]}. Exit code is 0 unless the input
 * itself is unreadable, so callers always get issues back as data.
 */
import { validateConfig, hasErrors } from '../src/index';

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

const raw = await readStdin();
let request: { config?: unknown; extraFieldTypes?: string[] };
try {
  request = JSON.parse(raw);
} catch (error) {
  process.stderr.write(`Input is not JSON: ${(error as Error).message}\n`);
  process.exit(2);
}
const issues = validateConfig(request.config, { extraFieldTypes: request.extraFieldTypes ?? [] });
process.stdout.write(JSON.stringify({ ok: !hasErrors(issues), issues }));
