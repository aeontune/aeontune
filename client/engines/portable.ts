/**
 * A number with 12 digits. Some controls and programs are worked out with `Math.log`, whose last
 * digit depends on the processor. The Rust files have to be the same wherever they are written.
 */
export const portable = (value: number) => Number(value.toPrecision(12));
