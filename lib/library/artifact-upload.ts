// Stay below the request-body limit, including on deployments behind a proxy.
export const MAX_ARTIFACT_BYTES = 3 * 1024 * 1024;

export function validArtifactName(name: string): boolean {
  return name.length <= 180 &&
    !/[/\\?%*:|"<>#\p{Cc}]/u.test(name) &&
    /^.+\.(pdf|png|jpe?g|gif|webp|md|markdown|txt|json|csv)$/i.test(name);
}

export function artifactDisplayName(relative: string): string {
  return relative.replace(/^uploads\/[a-f\d-]{36}\//i, "");
}
