import { useEffect, useRef, useState, type ReactNode } from "react";
import L from "leaflet";
import { LayersControl, MapContainer, ScaleControl, TileLayer, useMap, useMapEvents } from "react-leaflet";
import type { LatLngBoundsExpression, LatLngTuple } from "leaflet";
import "leaflet/dist/leaflet.css";
import { Crosshair, Maximize2, Minimize2, ChevronDown, ChevronUp } from "lucide-react";
import { HARYANA_CENTER, type LatLng } from "../../data/haryanaMaster";

export interface LegendItem {
  label: string;
  color: string;
  shape?: "dot" | "square" | "ring" | "line";
}

// Keeps clicks on overlay controls from reaching the map underneath.
function useBlockMap<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (ref.current) {
      L.DomEvent.disableClickPropagation(ref.current);
      L.DomEvent.disableScrollPropagation(ref.current);
    }
  }, []);
  return ref;
}

function ResizeOn({ dep }: { dep: unknown }) {
  const map = useMap();
  useEffect(() => {
    const id = setTimeout(() => map.invalidateSize(), 80);
    return () => clearTimeout(id);
  }, [dep, map]);
  return null;
}

function Coordinates() {
  const [p, setP] = useState<LatLng | null>(null);
  useMapEvents({
    mousemove(e) {
      setP({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
    mouseout() {
      setP(null);
    },
  });
  return (
    <div className="absolute bottom-1 left-2 z-[800] rounded bg-white/85 px-1.5 py-0.5 text-[10px] font-mono text-muted pointer-events-none">
      {p ? `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}` : "Move the pointer over the map"}
    </div>
  );
}

function Toolbar({ points, fullscreen, onFullscreen }: { points?: LatLng[]; fullscreen: boolean; onFullscreen: () => void }) {
  const map = useMap();
  const ref = useBlockMap<HTMLDivElement>();
  const btn = "grid place-items-center w-8 h-8 bg-white text-ink hover:bg-gt-purple/10 border border-black/10 first:rounded-t-md last:rounded-b-md -mt-px first:mt-0";
  return (
    <div ref={ref} className="absolute top-[88px] left-[10px] z-[800] flex flex-col shadow">
      {points && points.length > 0 && (
        <button type="button" className={btn} title="Fit to data" aria-label="Fit to data" onClick={() => map.fitBounds(points.map((p) => [p.lat, p.lng] as LatLngTuple), { padding: [30, 30], maxZoom: 14 })}>
          <Crosshair size={15} />
        </button>
      )}
      <button type="button" className={btn} title={fullscreen ? "Exit full screen" : "Full screen"} aria-label={fullscreen ? "Exit full screen" : "Full screen"} onClick={onFullscreen}>
        {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      </button>
    </div>
  );
}

function Legend({ items, title }: { items: LegendItem[]; title: string }) {
  const [open, setOpen] = useState(items.length <= 8); // long legends start collapsed so they do not cover the map
  const ref = useBlockMap<HTMLDivElement>();
  return (
    <div ref={ref} className="absolute bottom-6 left-2 z-[800] max-w-[220px] rounded-lg bg-white/95 border border-black/10 shadow text-[11px]">
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 font-semibold text-ink">
        {title} {open ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
      </button>
      {open && (
        <ul className="px-2.5 pb-2 space-y-1 max-h-48 overflow-y-auto">
          {items.map((i) => (
            <li key={i.label} className="flex items-center gap-2 text-muted">
              {i.shape === "line" ? (
                <span className="inline-block w-4 h-0.5" style={{ background: i.color }} />
              ) : (
                <span
                  className={`inline-block w-2.5 h-2.5 ${i.shape === "square" ? "rounded-sm" : "rounded-full"}`}
                  style={i.shape === "ring" ? { border: `2px solid ${i.color}` } : { background: i.color }}
                />
              )}
              {i.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Street map (OpenStreetMap), light map (CARTO) and imagery (Esri). All three need internet access.
export function BaseMap({
  children,
  height = 480,
  center = HARYANA_CENTER,
  zoom = 7,
  satelliteFirst = false,
  legend,
  legendTitle = "Legend",
  fitPoints,
}: {
  children?: ReactNode;
  height?: number | string;
  center?: LatLng;
  zoom?: number;
  satelliteFirst?: boolean;
  legend?: LegendItem[];
  legendTitle?: string;
  fitPoints?: LatLng[];
}) {
  const [fs, setFs] = useState(false);
  useEffect(() => {
    if (!fs) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFs(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fs]);

  return (
    <div className={fs ? "fixed inset-0 z-[2000] bg-white" : "rounded-xl overflow-hidden border border-border relative z-0"} style={fs ? undefined : { height }}>
      <MapContainer center={[center.lat, center.lng]} zoom={zoom} style={{ height: "100%", width: "100%" }} scrollWheelZoom>
        <LayersControl position="topright">
          <LayersControl.BaseLayer checked={!satelliteFirst} name="Street map">
            <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          </LayersControl.BaseLayer>
          <LayersControl.BaseLayer name="Light">
            <TileLayer attribution='&copy; OpenStreetMap &copy; <a href="https://carto.com/attributions">CARTO</a>' url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png" maxZoom={20} />
          </LayersControl.BaseLayer>
          <LayersControl.BaseLayer checked={satelliteFirst} name="Satellite">
            <TileLayer attribution="Imagery &copy; Esri" url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}" maxZoom={19} />
          </LayersControl.BaseLayer>
        </LayersControl>
        <ScaleControl position="bottomright" imperial={false} />
        <Toolbar points={fitPoints} fullscreen={fs} onFullscreen={() => setFs((v) => !v)} />
        <ResizeOn dep={fs} />
        <Coordinates />
        {legend && legend.length > 0 && <Legend items={legend} title={legendTitle} />}
        {children}
      </MapContainer>
    </div>
  );
}

export function FitBounds({ points, maxZoom = 16 }: { points: LatLng[]; maxZoom?: number }) {
  const map = useMap();
  const key = points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join("|");
  useEffect(() => {
    if (points.length === 0) return;
    const bounds: LatLngBoundsExpression = points.map((p) => [p.lat, p.lng] as LatLngTuple);
    map.fitBounds(bounds, { padding: [30, 30], maxZoom });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map, maxZoom]);
  return null;
}

export function MapClick({ onClick }: { onClick: (p: LatLng) => void }) {
  useMapEvents({
    click(e) {
      onClick({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
  });
  return null;
}

export const toTuple = (p: LatLng): LatLngTuple => [p.lat, p.lng];
