import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Button } from '@/components/ui/button';
import { useI18n } from '../../i18n';

const tenerife: L.LatLngTuple = [28.29, -16.57];
const pin = L.divIcon({
  className: '',
  iconSize: [32, 40],
  iconAnchor: [16, 40],
  html: '<svg viewBox="0 0 32 40" width="32" height="40" aria-hidden="true"><path d="M16 39S1 24 1 16a15 15 0 1 1 30 0c0 8-15 23-15 23Z" fill="#bc3b29" stroke="white" stroke-width="2"/><circle cx="16" cy="16" r="6" fill="white"/></svg>',
});

interface Props {
  latitude: unknown;
  longitude: unknown;
  editable: boolean;
  onChange: (lat: number | null, lng: number | null) => void;
}

export default function LocationPicker({ latitude, longitude, editable, onChange }: Props) {
  const { tx } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const [failed, setFailed] = useState(false);
  const update = useRef(onChange);
  useEffect(() => { update.current = onChange; }, [onChange]);

  function choose(point: L.LatLng) {
    const { lat, lng } = point.wrap();
    update.current(Number(lat.toFixed(6)), Number(lng.toFixed(6)));
  }

  useEffect(() => {
    const view = L.map(root.current!, { scrollWheelZoom: false, minZoom: 2 }).setView(tenerife, 9);
    map.current = view;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).on('tileerror', () => setFailed(true)).on('tileload', () => setFailed(false)).addTo(view);
    if (editable) view.on('click', (e) => choose(e.latlng));
    const observer = new ResizeObserver(() => view.invalidateSize());
    observer.observe(root.current!);
    return () => {
      observer.disconnect();
      view.remove();
      map.current = null;
    };
  }, [editable]);

  const label = tx('Property location', 'Ubicación del inmueble');
  useEffect(() => {
    const view = map.current;
    if (!view || typeof latitude !== 'number' || typeof longitude !== 'number' ||
        !(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) return;
    const point = L.latLng(latitude, longitude);
    view.setView(point, Math.max(16, view.getZoom()), { animate: false });
    const marker = L.marker(point, { icon: pin, draggable: editable, title: label }).addTo(view);
    marker.on('dragend', () => choose(marker.getLatLng()));
    return () => { marker.remove(); };
  }, [latitude, longitude, editable, label]);

  return (
    <div className="flex flex-col gap-2">
      <div ref={root} role="region" aria-label={label} className="isolate z-0 h-72 w-full rounded-lg border" />
      {failed && <p role="status" className="text-sm text-destructive">{tx('Map unavailable. Enter the coordinates above.', 'Mapa no disponible. Introduce las coordenadas arriba.')}</p>}
      {editable && (
        <>
          <p className="text-xs text-muted-foreground">{tx('Click the map or drag the pin, then save the property.', 'Pulsa en el mapa o arrastra el marcador y guarda el inmueble.')}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => map.current && choose(map.current.getCenter())}>{tx('Use map centre', 'Usar el centro del mapa')}</Button>
            <Button type="button" variant="ghost" size="sm" disabled={latitude == null && longitude == null} onClick={() => onChange(null, null)}>{tx('Clear pin', 'Quitar marcador')}</Button>
          </div>
        </>
      )}
    </div>
  );
}
