/** The command line of the song tools: paths, options with a value and flags without one */

export function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

export function arguments_(
  withValue: readonly string[],
  withoutValue: readonly string[] = [],
  given: readonly string[] = process.argv.slice(2),
) {
  const paths: string[] = [];
  const options = new Map<string, string>();
  const flags = new Set<string>();
  for (let index = 0; index < given.length; index++) {
    const argument = given[index];
    if (!argument.startsWith('--')) paths.push(argument);
    else if (withoutValue.includes(argument)) flags.add(argument);
    else if (withValue.includes(argument) && given[index + 1] !== undefined)
      options.set(argument, given[++index]);
    else fail(`Unknown option or missing value: ${argument}`);
  }
  return { paths, options, flags };
}

/** A range of bars such as `9-16`, or one bar */
export function bars(text: string) {
  const match = /^(\d+)(?:-(\d+))?$/.exec(text.trim());
  const from = Number(match?.[1]);
  const to = Number(match?.[2] ?? match?.[1]);
  if (!match || from < 1 || to < from) fail(`Write bars as 9-16 and not as ${text}`);
  return { from, to };
}

/** An option that is a number */
export function numeric(options: ReadonlyMap<string, string>, name: string): number | undefined {
  const text = options.get(name);
  if (text === undefined) return undefined;
  const value = Number(text);
  if (!text.trim() || !Number.isFinite(value)) fail(`${name} is a number and not ${text}`);
  return value;
}
