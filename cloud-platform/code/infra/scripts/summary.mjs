// Prints what `npm run synth:all` produced: every stack in each environment, how many AWS
// resources its CloudFormation template holds, and the main resource types.
// Fails if an environment is missing or has the wrong number of stacks.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const EXPECTED = { mgmt: 3, staging: 6, production: 7 };
let total = 0;
let failed = false;

for (const [env, expected] of Object.entries(EXPECTED)) {
  const dir = join('cdk.out', env);
  const manifestPath = join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    console.error(`Missing ${manifestPath}: run npm run synth:${env}`);
    failed = true;
    continue;
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const stacks = Object.entries(manifest.artifacts).filter(
    ([, a]) => a.type === 'aws:cloudformation:stack',
  );
  const account = stacks[0]?.[1].environment.split('/')[2] ?? '?';
  console.log(`\n${env} (placeholder account ${account}): ${stacks.length} stacks`);
  if (stacks.length !== expected) {
    console.error(`  expected ${expected} stacks in ${env}, found ${stacks.length}`);
    failed = true;
  }

  for (const [name, artifact] of stacks) {
    const file = artifact.properties.templateFile;
    const template = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    const types = {};
    for (const r of Object.values(template.Resources ?? {})) {
      if (r.Type === 'AWS::CDK::Metadata') continue;
      const short = r.Type.replace(/^AWS::/, '');
      types[short] = (types[short] ?? 0) + 1;
    }
    const count = Object.values(types).reduce((a, b) => a + b, 0);
    const top = Object.entries(types)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 4)
      .map(([t, n]) => (n > 1 ? `${t} x${n}` : t))
      .join(', ');
    console.log(`  ${name.padEnd(30)} ${String(count).padStart(3)} resources  ${top}`);
    total += 1;
  }
}

console.log(`\n${total} stacks synthesized with no AWS credentials.`);
console.log('Templates: cdk.out/<environment>/<stack>.template.json');
process.exit(failed ? 1 : 0);
