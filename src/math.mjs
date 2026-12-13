export const add = (a, b) => a + b;

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export const isLeapYear = (year) => {
  if (!Number.isInteger(year)) return false;
  if (year < 1000 || year > 9999) return false;
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
};

export const daysInYear = (year) => {
  if (!Number.isInteger(year)) return 0;
  if (year < 1000 || year > 9999) return 0;
  return isLeapYear(year) ? 366 : 365;
};

export const daysInMonth = (year, month) => {
  if (!Number.isInteger(year) || !Number.isInteger(month)) return 0;
  if (year < 1000 || year > 9999 || month < 1 || month > 12) return 0;
  return month === 2 && isLeapYear(year) ? 29 : DAYS_IN_MONTH[month - 1];
};

export const validDate = (text) => {
  if (typeof text !== 'string' || text.length !== 10) return false;
  for (let i = 0; i < 10; i += 1) {
    const code = text.charCodeAt(i);
    const isDash = i === 4 || i === 7;
    if (isDash ? code !== 45 : code < 48 || code > 57) return false;
  }
  const year = Number(text.slice(0, 4));
  const month = Number(text.slice(5, 7));
  const day = Number(text.slice(8, 10));
  if (year < 1000 || year > 9999) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  const maxDay = daysInMonth(year, month);
  return maxDay !== 0 && day <= maxDay;
};
