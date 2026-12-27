import type { SourceMapPoint } from './sourceLeadData';

// Zoom-8 tiles x212-214, y108-111 (12 images). The view is cropped to Taiwan and Penghu;
// Kinmen and Matsu sit in inset boxes that reuse two of the same tiles, so no item is dropped.
export const mapPoint = (latitude: number, longitude: number) => ({
  x: ((longitude + 180) / 360 * 256 - 212) * 256,
  y: ((1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2 * 256 - 108) * 256,
});
export const MAP_VIEW = { x: 185, y: 325, width: 545, height: 730 };
export type MapRegion = 'main' | 'kinmen' | 'matsu';
export type MapCluster = { key: string; region: MapRegion; x: number; y: number; count: number; items: SourceMapPoint[] };
export const INSETS: Record<'kinmen' | 'matsu', { x: number; y: number; width: number; height: number; tile: string; centre: [number, number] }> = {
  matsu: { x: 197, y: 337, width: 158, height: 118, tile: 'tile-8-213-108', centre: [26.16, 119.95] },
  kinmen: { x: 197, y: 467, width: 158, height: 118, tile: 'tile-8-212-110', centre: [24.43, 118.32] },
};
export const mapRegion = (point: SourceMapPoint): MapRegion =>
  point.longitude < 119.2 ? 'kinmen' : point.latitude > 25.65 && point.longitude < 120.6 ? 'matsu' : 'main';
// Places closer than this many map units merge into one dot with the summed count.
export const CLUSTER_DISTANCE = 64;
export function clusterMapPoints(points: SourceMapPoint[]): MapCluster[] {
  const clusters: MapCluster[] = [];
  for (const item of [...points].sort((a, b) => b.count - a.count)) {
    const region = mapRegion(item), at = mapPoint(item.latitude, item.longitude);
    const near = clusters.find(cluster => cluster.region === region && Math.hypot(cluster.x - at.x, cluster.y - at.y) <= CLUSTER_DISTANCE);
    if (!near) { clusters.push({ key: item.id, region, x: at.x, y: at.y, count: item.count, items: [item] }); continue; }
    const total = near.count + item.count;
    near.x = (near.x * near.count + at.x * item.count) / total;
    near.y = (near.y * near.count + at.y * item.count) / total;
    near.count = total;
    near.items.push(item);
  }
  for (const cluster of clusters) {
    cluster.items.sort((a, b) => b.count - a.count);
    cluster.key = cluster.items[0].id;
    if (cluster.region === 'main') {
      cluster.x = Math.min(MAP_VIEW.x + MAP_VIEW.width - 40, Math.max(MAP_VIEW.x + 40, cluster.x));
      cluster.y = Math.min(MAP_VIEW.y + MAP_VIEW.height - 40, Math.max(MAP_VIEW.y + 40, cluster.y));
    } else {
      const box = INSETS[cluster.region], centre = mapPoint(...INSETS[cluster.region].centre);
      cluster.x = Math.min(box.x + box.width - 42, Math.max(box.x + 42, box.x + box.width / 2 + (cluster.x - centre.x) / 2));
      cluster.y = Math.min(box.y + box.height - 34, Math.max(box.y + 34, box.y + box.height / 2 + (cluster.y - centre.y) / 2));
    }
  }
  return clusters;
}
// Count labels are white pills; each tries offsets around its dot until it covers no earlier pill.
export function placeCountLabels(clusters: MapCluster[], label: (cluster: MapCluster) => string) {
  const placed: { x: number; y: number; width: number; height: number }[] = [];
  return clusters.map(cluster => {
    const text = label(cluster), width = 26 + text.length * 11.5, height = 30;
    const offsets: [number, number][] = [[0, 40], [0, -40], [76, 0], [-76, 0], [56, 34], [-56, 34], [56, -34], [-56, -34], [0, 72], [0, -72]];
    let chosen = offsets[0];
    for (const [dx, dy] of offsets) {
      const rect = { x: cluster.x + dx - width / 2, y: cluster.y + dy - height / 2, width, height };
      const inside = rect.x >= MAP_VIEW.x + 2 && rect.y >= MAP_VIEW.y + 2 && rect.x + width <= MAP_VIEW.x + MAP_VIEW.width - 2 && rect.y + height <= MAP_VIEW.y + MAP_VIEW.height - 2;
      if (inside && !placed.some(other => rect.x < other.x + other.width && other.x < rect.x + width && rect.y < other.y + other.height && other.y < rect.y + height)) { chosen = [dx, dy]; break; }
    }
    const rect = { x: cluster.x + chosen[0] - width / 2, y: cluster.y + chosen[1] - height / 2, width, height };
    placed.push(rect);
    return { cluster, text, ...rect };
  });
}
