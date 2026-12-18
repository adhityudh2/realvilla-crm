import { importLibrary, setOptions } from '@googlemaps/js-api-loader';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '../../i18n';

const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
if (key) setOptions({ key, v: 'quarterly' });

// Same starting point and zoom as the property picker in Sanity Studio.
const tenerife = { lat: 28.0468, lng: -16.5722 };

interface Props {
  latitude: unknown;
  longitude: unknown;
  editable: boolean;
  onChange: (lat: number | null, lng: number | null) => void;
}

interface Picker {
  map: google.maps.Map;
  pin: google.maps.marker.AdvancedMarkerElement;
}

export default function LocationPicker({ latitude, longitude, editable, onChange }: Props) {
  const { tx } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState<Picker>();
  const [failed, setFailed] = useState(!key);
  const label = tx('Property location', 'Ubicación del inmueble');

  useEffect(() => {
    const node = root.current;
    if (!node || !key) return;
    let disposed = false;
    const host = window as Window & { gm_authFailure?: () => void };
    const previous = host.gm_authFailure;
    host.gm_authFailure = () => setFailed(true);
    // A property can be opened just to see its history. Only load a map near the location section.
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      Promise.all([importLibrary('maps'), importLibrary('marker')])
        .then(([{ Map }, { AdvancedMarkerElement }]) => {
          if (disposed) return;
          const map = new Map(node, {
            mapId: import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID',
            center: tenerife,
            zoom: 14,
            streetViewControl: false,
            clickableIcons: false,
            gestureHandling: 'cooperative',
            mapTypeControlOptions: { mapTypeIds: ['roadmap', 'satellite', 'hybrid'] },
          });
          setPicker({ map, pin: new AdvancedMarkerElement() });
        })
        .catch(() => { if (!disposed) setFailed(true); });
    }, { rootMargin: '180px' });
    observer.observe(node);
    return () => {
      disposed = true;
      observer.disconnect();
      host.gm_authFailure = previous;
    };
  }, []);

  useEffect(() => {
    if (!picker) return;
    const { map, pin } = picker;
    pin.title = label;
    pin.gmpDraggable = editable;
    if (!editable) return;
    function choose(event: google.maps.MapMouseEvent) {
      if (event.latLng) onChange(Number(event.latLng.lat().toFixed(6)), Number(event.latLng.lng().toFixed(6)));
    }
    const click = map.addListener('click', choose);
    const drag = pin.addListener('dragend', choose);
    return () => { click.remove(); drag.remove(); };
  }, [picker, editable, label, onChange]);

  useEffect(() => {
    if (!picker) return;
    const { map, pin } = picker;
    if (typeof latitude !== 'number' || typeof longitude !== 'number' ||
        !(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)) {
      pin.map = null;
      return;
    }
    const point = { lat: latitude, lng: longitude };
    pin.position = point;
    pin.map = map;
    map.setCenter(point);
    return () => { pin.map = null; };
  }, [latitude, longitude, picker]);

  function useCentre() {
    const centre = picker?.map.getCenter();
    if (centre) onChange(Number(centre.lat().toFixed(6)), Number(centre.lng().toFixed(6)));
  }

  return (
    <div className="flex flex-col gap-2">
      <div ref={root} role="region" aria-label={label} hidden={failed} className="isolate h-80 w-full rounded-lg border bg-muted" />
      {failed && <p role="status" className="text-sm text-destructive">{tx('Google Maps unavailable. Enter the coordinates above.', 'Google Maps no está disponible. Introduce las coordenadas arriba.')}</p>}
      {editable && (
        <>
          {!failed && <p className="text-xs text-muted-foreground">{tx('Click the map or drag the pin, then save the property.', 'Pulsa en el mapa o arrastra el marcador y guarda el inmueble.')}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={failed || !picker} onClick={useCentre}>{tx('Use map centre', 'Usar el centro del mapa')}</Button>
            <Button type="button" variant="ghost" size="sm" disabled={latitude == null && longitude == null} onClick={() => onChange(null, null)}>{tx('Clear pin', 'Quitar marcador')}</Button>
          </div>
        </>
      )}
    </div>
  );
}
