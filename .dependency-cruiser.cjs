/**
 * Layer rules for the Hessabi monorepo (light hexagonal architecture, see
 * docs/adr/ and TASKS context section 3). Outer layers depend on inner
 * layers, never the reverse.
 *
 * Always run from the repository root: every path regex below is relative to
 * it (`pnpm depcruise`).
 *
 * @type {import('dependency-cruiser').IConfiguration}
 */
module.exports = {
  forbidden: [
    {
      name: 'core-not-to-outer',
      comment: 'packages/core (domain + application) must not depend on outer layers.',
      severity: 'error',
      from: { path: '^packages/core/src' },
      to: { path: '^(packages/(db|infra|ui)|apps)/' },
    },
    {
      name: 'core-no-frameworks',
      comment:
        'packages/core has no framework, database, e-mail or validation-library dependency. ' +
        'Zod is allowed only if a later ADR says so; remove it from this rule then. ' +
        'The first alternative catches an unresolved bare module name, the second a ' +
        'resolved node_modules path (pnpm symlinks included).',
      severity: 'error',
      from: { path: '^packages/core/src' },
      to: {
        path: '(^|/node_modules/)(next|react|react-dom|next-intl|@prisma|pg|@neondatabase|nodemailer|zod)($|/)',
      },
    },
    {
      name: 'core-no-node-builtins',
      comment: 'packages/core must not use Node.js built-in modules (no I/O in the domain).',
      severity: 'error',
      from: { path: '^packages/core/src' },
      to: { dependencyTypes: ['core'] },
    },
    {
      name: 'domain-not-to-application',
      comment: 'The domain is the innermost layer: it must not import use cases or ports.',
      severity: 'error',
      from: { path: '^packages/core/src/domain' },
      to: { path: '^packages/core/src/application' },
    },
    {
      name: 'packages-not-to-apps',
      comment: 'Shared packages must never depend on an application.',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'ui-not-to-data',
      comment: 'packages/ui is presentation only: no database or infrastructure access.',
      severity: 'error',
      from: { path: '^packages/ui/' },
      to: { path: '^packages/(db|infra)/' },
    },
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Circular dependencies make the layering impossible to reason about.',
      from: {},
      to: { circular: true },
    },
    {
      name: 'not-to-unresolvable',
      severity: 'error',
      comment: 'Every import must resolve (a typo or a missing dependency is a bug).',
      from: {},
      to: { couldNotResolve: true },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(\\.next|dist|coverage|src/generated)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'apps/web/tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
