const officialPlan =
  /^https:\/\/backend-apps\.cne\.gob\.ec\/vi\/api\/Catalogos\/PlanTrabajo\/\d+\/\d+\/\d+$/;

export function isOfficialPlan(url: string) {
  return officialPlan.test(url);
}

export function officialPageUrl(
  sourceUrl: string,
  page: number,
): string | null {
  if (!isOfficialPlan(sourceUrl) || !Number.isSafeInteger(page) || page < 1)
    return null;
  return `${sourceUrl}#page=${page}`;
}
