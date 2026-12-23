const EARTH_RADIUS_KM = 6371;
const MINUTES_PER_KM = 4; // ~15 km/h realistic Indian urban delivery speed
const HANDOFF_BUFFER_MINUTES = 5; // pickup + drop handoff buffer

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number
): number {
  const dLat = toRad(toLat - fromLat);
  const dLng = toRad(toLng - fromLng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(fromLat)) *
      Math.cos(toRad(toLat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export function calculateEtaBreakdown(
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number,
  prepMinutes: number
): {
  distanceKm: number;
  prepMinutes: number;
  travelMinutes: number;
  etaMinutes: number;
} {
  const distanceKm = haversineDistanceKm(userLat, userLng, restLat, restLng);
  const travelMinutes = Math.ceil(distanceKm * MINUTES_PER_KM + HANDOFF_BUFFER_MINUTES);
  const etaMinutes = Math.round(prepMinutes) + travelMinutes;
  return {
    distanceKm,
    prepMinutes: Math.round(prepMinutes),
    travelMinutes,
    etaMinutes,
  };
}
