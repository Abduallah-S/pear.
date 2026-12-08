export function abbreviateUnitedStates(text: string) {
  return text.replace(/(^|,\s*)United States(?: of America)?$/i, '$1USA');
}

export function formatStopAddress(name: string, address: string) {
  const repeatedName = `${name},`;
  const streetAddress = address
    .toLowerCase()
    .startsWith(repeatedName.toLowerCase())
    ? address.slice(repeatedName.length).trimStart()
    : address;
  return abbreviateUnitedStates(streetAddress);
}
