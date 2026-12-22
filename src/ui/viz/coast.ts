// The land outline on a flat map drawn by hand (#1033): Natural Earth 1:110m, bundled with the app (assets/basemap.ts), so
// a map with no 3D and no map library still shows where the coasts are. The caller sets the fill, stroke and projection.
import { BASEMAP } from '@/assets/basemap';

type Ring = number[][];
type Land = { features: { geometry: { type: string; coordinates: Ring[] | Ring[][] } }[] };

export function drawLand(g: Pick<CanvasRenderingContext2D, 'beginPath' | 'moveTo' | 'lineTo' | 'fill' | 'stroke'>, project: (lon: number, lat: number) => readonly [number, number]) {
  for (const f of (BASEMAP.land as unknown as Land).features) {
    const polys = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) as Ring[][];
    for (const poly of polys) {
      g.beginPath();
      for (const ring of poly)
        ring.forEach(([lon, lat], i) => {
          const [x, y] = project(lon, lat);
          if (i) g.lineTo(x, y);
          else g.moveTo(x, y);
        });
      g.fill();
      g.stroke();
    }
  }
}
