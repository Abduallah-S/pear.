export function crossesMapSeam(longitude: number) {
  return Math.abs(mapLongitude(longitude, false)) > 150;
}

export function mapLongitude(longitude: number, shifted: boolean) {
  const west = shifted ? 0 : -180;
  return ((((longitude - west) % 360) + 360) % 360) + west;
}
