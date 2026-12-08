export function formatStopAddress(name: string, address: string) {
  const repeatedName = `${name},`;
  const streetAddress = address
    .toLowerCase()
    .startsWith(repeatedName.toLowerCase())
    ? address.slice(repeatedName.length).trimStart()
    : address;
  return streetAddress.replace(
    /,\s*United States(?: of America)?$/i,
    ', USA',
  );
}
