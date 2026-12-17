import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const testsWorkflow = readFileSync(new URL('../.github/workflows/tests.yml', import.meta.url), 'utf8');
const vitestConfig = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8');
const badgeScript = fileURLToPath(new URL('../scripts/publish-coverage-badge.sh', import.meta.url));
const pagesWorkflow = readFileSync(new URL('../.github/workflows/deploy-pages.yml', import.meta.url), 'utf8');

describe('CI coverage badge and Pages publication', () => {
  it('rejects line coverage below 80%', () => {
    expect(vitestConfig).toMatch(/thresholds:\s*\{\s*lines:\s*80\s*\}/);
    expect(testsWorkflow).toContain('npm run test:coverage');
    expect(testsWorkflow).toContain('npm run test:coverage:core');
  });

  it('does not restart the complete test workflow for an updated badge', () => {
    expect(testsWorkflow).toContain("paths-ignore:\n      - 'badges/coverage.json'");
    expect(testsWorkflow).toContain('bash scripts/publish-coverage-badge.sh');
    expect(testsWorkflow.indexOf('bash scripts/publish-coverage-badge.sh'))
      .toBeGreaterThan(testsWorkflow.indexOf('run e2e'));
  });

  it('allows badge changes to publish the most recent main revision', () => {
    expect(testsWorkflow).not.toContain('[skip ci]');
    expect(pagesWorkflow).toContain('branches: [main]');
    expect(pagesWorkflow).not.toContain('paths-ignore:');
  });

  it('isolates PR builds from production Pages deployments', () => {
    expect(pagesWorkflow).toContain('group: pages-${{ github.ref }}');
    expect(pagesWorkflow).toContain('cancel-in-progress: true');
    expect(pagesWorkflow).toContain('uses: actions/deploy-pages@v4');
  });

  it('publishes a release only after Pages deploys a main build with the matching tag', () => {
    expect(pagesWorkflow).toContain('VITE_APP_RELEASE_TAG:');
    expect(pagesWorkflow).toContain("format('companion-auto-{0}-{1}', github.run_number, github.sha)");
    expect(pagesWorkflow).toContain("if: github.ref == 'refs/heads/main' && github.event_name != 'pull_request'");
    expect(pagesWorkflow).toContain('needs: [build, deploy]');
    expect(pagesWorkflow).toContain('contents: write');
    expect(pagesWorkflow).toContain('tag="companion-auto-${GITHUB_RUN_NUMBER}-${GITHUB_SHA}"');
    expect(pagesWorkflow).toContain('gh release create "$tag"');
    expect(pagesWorkflow).toContain('--target "$GITHUB_SHA"');
    expect(pagesWorkflow).toContain('--generate-notes');
    expect(pagesWorkflow).toContain('--latest');
  });

  it('uses the exact version from the deployed manifest for the release title', () => {
    expect(vitestConfig).toContain('resolvePublishedAppVersion(baseVersion, process.env.VITE_APP_RELEASE_TAG)');
    expect(pagesWorkflow).toContain("require('./dist/version.json').version");
    expect(pagesWorkflow).toContain('version: ${{ steps.published-version.outputs.version }}');
    expect(pagesWorkflow).toContain('APP_VERSION: ${{ needs.build.outputs.version }}');
    expect(pagesWorkflow).toContain('--title "Companion v${version} · build #${GITHUB_RUN_NUMBER}"');
  });

  it('retains exactly three automatic releases while protecting manual releases and all unrelated tags', () => {
    expect(pagesWorkflow).toContain('gh api --paginate');
    expect(pagesWorkflow).toContain('.draft == false');
    expect(pagesWorkflow).toContain('startswith("companion-auto-")');
    expect(pagesWorkflow).toContain('sort_by(.published_at) | reverse | .[3:]');
    expect(pagesWorkflow).toContain('gh release delete "$tag" --yes --cleanup-tag');
    expect(pagesWorkflow).not.toContain('dev-drprasad/delete-older-releases');
  });
});

describe('badge push against a real Git remote', () => {
  function withRemote(run: (fixture: { work: string; remote: string; original: string; git: (cwd: string, ...args: string[]) => string }) => void) {
    const temp = mkdtempSync(join(tmpdir(), 'companion-badge-'));
    const work = join(temp, 'work');
    const remote = join(temp, 'remote.git');
    const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    try {
      git(temp, 'init', '--bare', remote);
      git(temp, 'init', '-b', 'main', work);
      git(work, 'config', 'user.name', 'Test');
      git(work, 'config', 'user.email', 'test@example.invalid');
      mkdirSync(join(work, 'badges'));
      writeFileSync(join(work, 'badges/coverage.json'), 'old');
      git(work, 'add', '.');
      git(work, 'commit', '-m', 'Initial revision');
      git(work, 'remote', 'add', 'origin', remote);
      git(work, 'push', 'origin', 'main');
      run({ work, remote, git, original: git(work, 'rev-parse', 'HEAD') });
    } finally { rmSync(temp, { recursive: true, force: true }); }
  }

  it('publishes the new badge on current main', () => withRemote(({ work, remote, git, original }) => {
    writeFileSync(join(work, 'badges/coverage.json'), 'new');
    const result = spawnSync('bash', [badgeScript], { cwd: work, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(git(remote, 'show', 'main:badges/coverage.json')).toBe('new');
    expect(git(remote, 'rev-parse', 'main^')).toBe(original);
  }));

  it('leaves newer main untouched when an older run finishes', () => withRemote(({ work, remote, git, original }) => {
    git(work, 'commit', '--allow-empty', '-m', 'New main revision');
    git(work, 'push', 'origin', 'main');
    const newer = git(remote, 'rev-parse', 'main');
    git(work, 'checkout', '--detach', original);
    writeFileSync(join(work, 'badges/coverage.json'), 'obsolete');
    const result = spawnSync('bash', [badgeScript], { cwd: work, encoding: 'utf8' });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('no longer represents main');
    expect(git(remote, 'rev-parse', 'main')).toBe(newer);
    expect(git(remote, 'show', 'main:badges/coverage.json')).toBe('old');
  }));

  it('keeps test success if main advances while Git is pushing the badge', () => withRemote(({ work, remote, git, original }) => {
    git(work, 'commit', '--allow-empty', '-m', 'Concurrent main revision');
    const newer = git(work, 'rev-parse', 'HEAD');
    git(work, 'push', 'origin', 'HEAD:refs/heads/pending');
    git(work, 'checkout', '--detach', original);
    writeFileSync(join(work, '.git/hooks/pre-push'),
      `#!/bin/sh\ngit -C "${remote}" update-ref refs/heads/main "${newer}" "${original}"\n`, { mode: 0o755 });
    writeFileSync(join(work, 'badges/coverage.json'), 'obsolete');
    const result = spawnSync('bash', [badgeScript], { cwd: work, encoding: 'utf8' });
    expect(result.stderr).toMatch(/failed to update ref|incorrect old value provided/);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('main advanced before the push');
    expect(git(remote, 'rev-parse', 'main')).toBe(newer);
    expect(git(remote, 'show', 'main:badges/coverage.json')).toBe('old');
  }));

  it('does not hide policy failures when push is denied on current main', () => withRemote(({ work, remote, git, original }) => {
    writeFileSync(join(remote, 'hooks/pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    writeFileSync(join(work, 'badges/coverage.json'), 'new');
    const result = spawnSync('bash', [badgeScript], { cwd: work, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('pre-receive hook declined');
    expect(git(remote, 'rev-parse', 'main')).toBe(original);
  }));
});
