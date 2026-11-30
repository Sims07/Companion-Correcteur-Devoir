/**
 * A published Pages build gets the workflow run number as its patch number.
 * Major/minor remain explicitly controlled by package.json. Local builds and
 * PR previews have no release tag and retain the package version.
 */
export function resolvePublishedAppVersion(baseVersion: string, releaseTag?: string | null): string {
  const match = /^(\d+)\.(\d+)\.\d+$/.exec(baseVersion);
  const release = /^companion-auto-([1-9]\d*)-[a-f0-9]{40}$/.exec(releaseTag ?? '');
  return match && release ? `${match[1]}.${match[2]}.${release[1]}` : baseVersion;
}
