/*
 * What the desktop versions can do, feature by feature, from docs/desktop/features.json. Each
 * entry names the section of docs/USER_INTERFACE.md that describes it for the web version.
 */

export const VERSIONS = ['tauri', 'rust'] as const;
export type Version = (typeof VERSIONS)[number];
export const STATUSES = ['same', 'different', 'missing', 'does not apply'] as const;
export type Status = (typeof STATUSES)[number];

export interface FeatureState {
  status: Status;
  /** A test, or what was checked and on which day. Needed for "same" and "different". */
  evidence?: string;
  /** What differs, or why it does not apply */
  note?: string;
}

export type Feature = { id: string; section: string; feature: string } & Record<
  Version,
  FeatureState
>;

export interface FeatureList {
  /** Sections of the document that describe nothing a version could have */
  notFeatures: string[];
  features: Feature[];
}

/** The headings of the document below its title */
export const sections = (markdown: string) =>
  [...markdown.matchAll(/^#{2,3} (.+)$/gm)].map(([, heading]) => heading.trim());

/** Everything that is wrong with the list, in words */
export function featureProblems(list: FeatureList, markdown: string): string[] {
  const problems: string[] = [];
  const headings = sections(markdown);
  const ids = new Set<string>();
  for (const feature of list.features) {
    const { id, section } = feature;
    if (ids.has(id)) problems.push(`${id} is there twice`);
    ids.add(id);
    if (!headings.includes(section)) problems.push(`${id} names no section: ${section}`);
    for (const version of VERSIONS) {
      const state = feature[version] as FeatureState | undefined;
      if (!state || !STATUSES.includes(state.status)) {
        problems.push(`${id} has no status for ${version}`);
        continue;
      }
      const { status, evidence, note } = state;
      if ((status === 'same' || status === 'different') && !evidence?.trim())
        problems.push(`${id} is "${status}" in ${version} without evidence`);
      if ((status === 'different' || status === 'does not apply') && !note?.trim())
        problems.push(`${id} is "${status}" in ${version} without a note`);
    }
  }
  const described = new Set([...list.notFeatures, ...list.features.map(({ section }) => section)]);
  for (const heading of headings)
    if (!described.has(heading)) problems.push(`The section ${heading} has no feature`);
  for (const heading of list.notFeatures)
    if (!headings.includes(heading)) problems.push(`There is no section ${heading}`);
  return problems;
}

/** The list as a Markdown table, with the sum of each status at the end */
export function featureTable({ features }: FeatureList, only?: Status): string {
  const cell = ({ status, note }: FeatureState) => (note ? `${status}: ${note}` : status);
  const shown = features.filter(
    (feature) => !only || VERSIONS.some((version) => feature[version].status === only),
  );
  const sums = VERSIONS.map((version) => {
    const count = (status: Status) =>
      features.filter((feature) => feature[version].status === status).length;
    return `${version}: ${STATUSES.map((status) => `${count(status)} ${status}`).join(', ')}`;
  });
  return [
    '| Feature | Section | Tauri | Rust |',
    '| --- | --- | --- | --- |',
    ...shown.map(
      ({ feature, section, tauri, rust }) =>
        `| ${feature} | ${section} | ${cell(tauri)} | ${cell(rust)} |`,
    ),
    '',
    ...sums,
  ].join('\n');
}
