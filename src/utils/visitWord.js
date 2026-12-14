/** "1 wizyta", "2 wizyty", "5 wizyt". */
export const visitWord = (count) => {
  const n = Number(count);
  if (n === 1) return "wizyta";
  return n % 10 >= 2 && n % 10 <= 4 && !(n % 100 >= 12 && n % 100 <= 14) ? "wizyty" : "wizyt";
};
