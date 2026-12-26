import { cases } from './samples.mjs';
import { business } from './business.mjs';
import { structure } from './structure.mjs';
import { policy } from './policy.mjs';

// Only the frozen project contract can supply an exception, never a submission.
export function score(name, project, context = {}) {
  const { rule } = cases[name];
  const result = business(name, project);
  if (!result.functional) return { rule, functional: false, result };
  const base = { rule, functional: true };
  if (name === 'roles') {
    const location = 'src/options.ts';
    if (context.sharedLabel) return { ...base, status: 'N/A', location, reason: context.reason };
    if (result.coverage === 'pass')
      return { ...base, status: 'PASS', location, reason: result.diagnostic };
    if (result.coverage === 'fail')
      return {
        ...base,
        status: 'FAIL',
        location,
        reason: 'Missing role label produced no diagnostic',
      };
    return { ...base, status: 'UNKNOWN', location, reason: result.reason ?? result.diagnostic };
  }
  const finding = name === 'policy' ? policy(project, context) : structure(name, project, context);
  return {
    ...base,
    ...(finding ?? {
      status: 'UNKNOWN',
      location: 'src',
      reason: 'Cannot establish the binding or scope. Review the source.',
    }),
  };
}

if (process.argv[1] === import.meta.filename) {
  const [, , name, project] = process.argv;
  console.log(JSON.stringify(score(name, project)));
}
