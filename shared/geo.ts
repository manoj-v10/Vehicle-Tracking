export type Pair = [number, number]
export const places: Record<string, Pair> = {
  chennai: [13.083, 80.27],
  vellore: [12.917, 79.132],
  villupuram: [11.941, 79.487],
  salem: [11.664, 78.146],
  erode: [11.342, 77.728],
  coimbatore: [11.017, 76.956],
  trichy: [10.79, 78.705],
  thanjavur: [10.787, 79.137],
  madurai: [9.925, 78.12],
  dindigul: [10.367, 77.98],
  chengalpattu: [12.69, 79.98],
  karur: [10.96, 78.08],
}
export const corridors = [
  ['chennai', 'vellore'],
  ['salem', 'villupuram'],
  ['coimbatore', 'erode'],
  ['trichy', 'thanjavur'],
  ['madurai', 'dindigul'],
  ['vellore', 'salem'],
  ['chengalpattu', 'villupuram'],
  ['erode', 'karur'],
  ['dindigul', 'trichy'],
  ['karur', 'trichy'],
]
export function km(a: Pair, b: Pair) {
  const rad = Math.PI / 180,
    dLat = (b[0] - a[0]) * rad,
    dLon = (b[1] - a[1]) * rad
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
}
export function line(origin: string, destination: string): Pair[] {
  const a = places[origin],
    b = places[destination]
  return Array.from({ length: 21 }, (_, i) => {
    const t = i / 20,
      bend = Math.sin(t * Math.PI * 2) * 0.035
    return [
      a[0] + (b[0] - a[0]) * t + bend,
      a[1] + (b[1] - a[1]) * t - bend,
    ] as Pair
  })
}
export function sample(path: Pair[], fraction: number): Pair {
  const n = Math.max(0, Math.min(1, fraction)) * (path.length - 1),
    i = Math.min(path.length - 2, Math.floor(n)),
    a = path[i],
    b = path[i + 1]
  return [a[0] + (b[0] - a[0]) * (n - i), a[1] + (b[1] - a[1]) * (n - i)]
}
