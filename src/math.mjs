export const add = (a, b) => a + b;

export const countLabels = (values) =>
  new Set(
    values
      .map((value) => value.trim().normalize('NFC').toLowerCase())
      .filter((label) => label.length > 0)
  ).size;
