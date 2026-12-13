export const add = (a, b) => a + b;

export const uniqueLabels = (values) => {
  const seen = new Set();
  const result = [];
  for (const value of values ?? []) {
    if (typeof value !== 'string') continue;
    const label = value.trim().toLowerCase();
    if (label === '' || seen.has(label)) continue;
    seen.add(label);
    result.push(label);
  }
  return result;
};
