// Vietnamese names: the family name comes first and people are called by the last word or two.

// Sorts by given name, then by the rest of the name.
const sortKey = (name) => name.split(' ').reverse().join(' ');
export const compareNames = (a, b) => sortKey(a).localeCompare(sortKey(b), 'vi');

// "Nguyễn Thị Minh Anh" -> "Minh Anh". Adds words from the front while two people would look the same.
export function shortNames(names) {
  const short = (name, count) => name.split(' ').slice(-count).join(' ');
  return new Map(names.map((name) => {
    let count = 2;
    while (count < name.split(' ').length
      && names.some((other) => other !== name && short(other, count) === short(name, count))) count++;
    return [name, short(name, count)];
  }));
}
