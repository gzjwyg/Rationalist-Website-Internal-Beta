/** Place notes alongside their references without overlap. Fractional positions feed the
 * next floor before rounding, matching the browser layout's original order of operations. */
export function placeSidenotes(notes: readonly { top: number; height: number }[], base: number): number[] {
  let floor = 0;
  return notes.map((note) => {
    const top = Math.max(note.top - base - 3, floor);
    floor = top + note.height + 14;
    return Math.round(top);
  });
}
