import * as React from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { LocateFixed, RotateCcw, Search } from 'lucide-react'
import type { Geozone } from '@/types/utm'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export interface MapWaypointPoint {
  latitude: number
  longitude: number
  altitude: number
}

export interface GeozoneConflict {
  zone: Geozone
  waypointIndex: number
  kind: 'POINT' | 'SEGMENT'
}

interface FlightRouteMap2DProps {
  waypoints: Array<{ latitude: string; longitude: string; altitude: string }>
  geozones: Geozone[]
  defaultAltitude: number
  focusTarget?: { lat: number; lng: number; seq: number } | null
  onAddOrPickPoint: (lat: number, lng: number, label?: string) => void
  onMovePoint: (index: number, lat: number, lng: number) => void
  onResetRoute: () => void
  conflicts: GeozoneConflict[]
}

const DANANG_CENTER: [number, number] = [108.2245, 16.0612]
const DANANG_BOUNDS: [[number, number], [number, number]] = [
  [107.88, 15.90],
  [108.38, 16.24],
]

const OSM_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
    },
  ],
}

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)))
}

function circlePolygonCoords(lat: number, lng: number, radiusMeters: number, steps = 64): [number, number][] {
  const coords: [number, number][] = []
  const R = 6371000
  const latRad = (lat * Math.PI) / 180
  const lngRad = (lng * Math.PI) / 180
  const angDist = Math.max(10, radiusMeters) / R

  for (let i = 0; i <= steps; i++) {
    const bearing = (2 * Math.PI * i) / steps
    const pLat = Math.asin(
      Math.sin(latRad) * Math.cos(angDist) + Math.cos(latRad) * Math.sin(angDist) * Math.cos(bearing),
    )
    const pLng =
      lngRad +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angDist) * Math.cos(latRad),
        Math.cos(angDist) - Math.sin(latRad) * Math.sin(pLat),
      )
    coords.push([(pLng * 180) / Math.PI, (pLat * 180) / Math.PI])
  }
  return coords
}

function altitudeOverlapsZone(alt: number, zone: Geozone): boolean {
  if (!Number.isFinite(alt)) return true
  const minAlt = Number.isFinite(zone.minAltitudeM) ? zone.minAltitudeM : 0
  const maxAlt = Number.isFinite(zone.maxAltitudeM) ? zone.maxAltitudeM : 120
  return alt >= minAlt && alt <= maxAlt
}

export function detectGeozoneConflicts(
  waypoints: Array<{ latitude: string; longitude: string; altitude: string }>,
  geozones: Geozone[],
  fallbackAltitude: number,
): GeozoneConflict[] {
  const activeZones = geozones.filter((z) => z.isActive && !z.deletedAt)
  if (activeZones.length === 0) return []

  const validPts = waypoints
    .map((wp, idx) => ({
      idx,
      lat: Number(String(wp.latitude).trim().replace(',', '.')),
      lng: Number(String(wp.longitude).trim().replace(',', '.')),
      alt: wp.altitude.trim()
        ? Number(String(wp.altitude).trim().replace(',', '.'))
        : fallbackAltitude,
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))

  const seen = new Set<string>()
  const conflicts: GeozoneConflict[] = []

  for (const pt of validPts) {
    for (const zone of activeZones) {
      const dist = haversineMeters(pt.lat, pt.lng, zone.centerLat, zone.centerLng)
      if (dist <= zone.radiusMeters && altitudeOverlapsZone(pt.alt, zone)) {
        const key = `${zone.id}:${pt.idx}:POINT`
        if (!seen.has(key)) {
          seen.add(key)
          conflicts.push({ zone, waypointIndex: pt.idx, kind: 'POINT' })
        }
      }
    }
  }

  for (let i = 0; i < validPts.length - 1; i++) {
    const a = validPts[i]
    const b = validPts[i + 1]
    for (let s = 1; s < 10; s++) {
      const t = s / 10
      const lat = a.lat + (b.lat - a.lat) * t
      const lng = a.lng + (b.lng - a.lng) * t
      const alt = a.alt + (b.alt - a.alt) * t
      for (const zone of activeZones) {
        const dist = haversineMeters(lat, lng, zone.centerLat, zone.centerLng)
        if (dist <= zone.radiusMeters && altitudeOverlapsZone(alt, zone)) {
          const key = `${zone.id}:${i}:SEGMENT`
          if (!seen.has(key)) {
            seen.add(key)
            conflicts.push({ zone, waypointIndex: i, kind: 'SEGMENT' })
          }
        }
      }
    }
  }

  return conflicts
}

export async function reverseGeocodeDaNang(lat: number, lng: number): Promise<string | null> {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=16&addressdetails=1&accept-language=vi`
    const res = await fetch(url)
    if (!res.ok) return null
    const data = (await res.json()) as {
      name?: string
      address?: {
        road?: string
        suburb?: string
        quarter?: string
        city_district?: string
        town?: string
        city?: string
      }
      display_name?: string
    }
    const parts = [
      data.name || data.address?.road,
      data.address?.suburb || data.address?.quarter || data.address?.city_district,
      data.address?.city || data.address?.town || 'Đà Nẵng',
    ].filter(Boolean)
    if (parts.length > 0) {
      return [...new Set(parts)].slice(0, 3).join(', ').slice(0, 255)
    }
    return data.display_name ? data.display_name.slice(0, 120) : null
  } catch {
    return null
  }
}

export interface SearchPlaceResult {
  place_id: number
  display_name: string
  lat: string
  lon: string
}

export function parseDaNangCoord(raw: string): { lat: number; lng: number } | null {
  const match = raw.trim().match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/)
  if (!match) return null
  const lat = Number(match[1])
  const lng = Number(match[2])
  if (lat >= 15.85 && lat <= 16.3 && lng >= 107.8 && lng <= 108.45) {
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) }
  }
  return null
}

export async function searchDaNangPlaces(query: string): Promise<SearchPlaceResult[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&bounded=1&viewbox=107.88,16.24,108.38,15.90&accept-language=vi&q=${encodeURIComponent(query.trim() + ', Đà Nẵng')}`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Không tìm được địa điểm.')
  return (await res.json()) as SearchPlaceResult[]
}

export function FlightRouteMap2D({
  waypoints,
  geozones,
  defaultAltitude,
  focusTarget,
  onAddOrPickPoint,
  onMovePoint,
  onResetRoute,
  conflicts,
}: FlightRouteMap2DProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const mapRef = React.useRef<maplibregl.Map | null>(null)
  const markersRef = React.useRef<maplibregl.Marker[]>([])
  const popupRef = React.useRef<maplibregl.Popup | null>(null)

  const onAddRef = React.useRef(onAddOrPickPoint)
  const onMoveRef = React.useRef(onMovePoint)
  onAddRef.current = onAddOrPickPoint
  onMoveRef.current = onMovePoint

  const [mapReady, setMapReady] = React.useState(false)
  const [searchQuery, setSearchQuery] = React.useState('')
  const [searching, setSearching] = React.useState(false)
  const [searchResults, setSearchResults] = React.useState<SearchPlaceResult[]>([])
  const [searchError, setSearchError] = React.useState('')

  // Initialize MapLibre GL JS
  React.useEffect(() => {
    const el = containerRef.current
    if (!el || mapRef.current) return

    const map = new maplibregl.Map({
      container: el,
      style: OSM_STYLE,
      center: DANANG_CENTER,
      zoom: 12.5,
      minZoom: 10.5,
      maxZoom: 18,
      maxBounds: DANANG_BOUNDS,
    })

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')

    map.on('load', () => {
      map.addSource('geozones-src', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
      map.addLayer({
        id: 'geozones-fill',
        type: 'fill',
        source: 'geozones-src',
        paint: {
          'fill-color': ['get', 'color'],
          'fill-opacity': 0.18,
        },
      })
      map.addLayer({
        id: 'geozones-outline',
        type: 'line',
        source: 'geozones-src',
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 2,
          'line-dasharray': [3, 2],
        },
      })

      map.addSource('route-src', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      })
      map.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'route-src',
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 3,
          'line-dasharray': [2, 1.5],
        },
      })

      map.on('mouseenter', 'geozones-fill', () => {
        map.getCanvas().style.cursor = 'pointer'
      })
      map.on('mouseleave', 'geozones-fill', () => {
        map.getCanvas().style.cursor = 'crosshair'
      })
      map.on('click', 'geozones-fill', (ev: maplibregl.MapLayerMouseEvent) => {
        const feat = ev.features?.[0]
        if (!feat || !feat.properties) return
        const { code, name, zoneType, altRange } = feat.properties as Record<string, string>
        popupRef.current?.remove()
        popupRef.current = new maplibregl.Popup({ closeButton: true, maxWidth: '240px' })
          .setLngLat(ev.lngLat)
          .setHTML(
            `<div style="font-size:12px;line-height:1.4;color:#0f172a">
              <strong>${code || ''} · ${name || 'Geozone'}</strong><br/>
              Loại: ${zoneType || 'NFZ'} · Độ cao: ${altRange || '0–120 m'}
            </div>`,
          )
          .addTo(map)
      })

      map.getCanvas().style.cursor = 'crosshair'
      setMapReady(true)
    })

    map.on('click', (ev: maplibregl.MapMouseEvent) => {
      // Allow adding waypoint even when clicking inside a Geozone so user sees immediate conflict warning
      onAddRef.current(Number(ev.lngLat.lat.toFixed(6)), Number(ev.lngLat.lng.toFixed(6)))
    })

    mapRef.current = map
    return () => {
      markersRef.current.forEach((m) => m.remove())
      markersRef.current = []
      popupRef.current?.remove()
      map.remove()
      mapRef.current = null
      setMapReady(false)
    }
  }, [])

  // Sync Geozones layer
  React.useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return
    const src = map.getSource('geozones-src') as maplibregl.GeoJSONSource | undefined
    if (!src) return

    const activeZones = geozones.filter((z) => z.isActive && !z.deletedAt)
    const features = activeZones.map((z) => {
      const color =
        z.zoneType === 'NFZ'
          ? '#ef4444'
          : z.zoneType === 'RESTRICTED'
            ? '#f59e0b'
            : '#8b5cf6'
      return {
        type: 'Feature' as const,
        properties: {
          code: z.code,
          name: z.name,
          zoneType: z.zoneType,
          altRange: `${z.minAltitudeM ?? 0}–${z.maxAltitudeM ?? 120} m AGL`,
          color,
        },
        geometry: {
          type: 'Polygon' as const,
          coordinates: [circlePolygonCoords(z.centerLat, z.centerLng, z.radiusMeters)],
        },
      }
    })
    src.setData({ type: 'FeatureCollection', features })
  }, [geozones, mapReady])

  // Sync Route line & draggable Markers
  React.useEffect(() => {
    const map = mapRef.current
    if (!map || !mapReady) return

    markersRef.current.forEach((m) => m.remove())
    markersRef.current = []

    const validPts = waypoints
      .map((wp, idx) => ({
        idx,
        lat: Number(String(wp.latitude).trim().replace(',', '.')),
        lng: Number(String(wp.longitude).trim().replace(',', '.')),
        alt: wp.altitude.trim()
          ? Number(String(wp.altitude).trim().replace(',', '.'))
          : defaultAltitude,
      }))
      .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng))

    const conflictSegIndices = new Set(
      conflicts.filter((c) => c.kind === 'SEGMENT').map((c) => c.waypointIndex),
    )
    const conflictPointIndices = new Set(
      conflicts.filter((c) => c.kind === 'POINT').map((c) => c.waypointIndex),
    )

    const src = map.getSource('route-src') as maplibregl.GeoJSONSource | undefined
    if (src) {
      const lineFeatures = []
      for (let i = 0; i < validPts.length - 1; i++) {
        const a = validPts[i]
        const b = validPts[i + 1]
        const isConflict =
          conflictSegIndices.has(i) ||
          conflictPointIndices.has(a.idx) ||
          conflictPointIndices.has(b.idx)
        lineFeatures.push({
          type: 'Feature' as const,
          properties: { color: isConflict ? '#ef4444' : '#0284c7' },
          geometry: {
            type: 'LineString' as const,
            coordinates: [
              [a.lng, a.lat],
              [b.lng, b.lat],
            ],
          },
        })
      }
      src.setData({ type: 'FeatureCollection', features: lineFeatures })
    }

    validPts.forEach((pt, orderIdx) => {
      const isFirst = orderIdx === 0
      const isLast = orderIdx === validPts.length - 1 && validPts.length >= 2
      const hasConflict = conflictPointIndices.has(pt.idx)
      const bg = hasConflict
        ? '#ef4444'
        : isFirst
          ? '#10b981'
          : isLast
            ? '#f59e0b'
            : '#0284c7'

      const el = document.createElement('div')
      el.className = 'flex items-center justify-center rounded-full text-white font-semibold shadow-md border-2 border-white select-none'
      el.style.width = '26px'
      el.style.height = '26px'
      el.style.fontSize = '11px'
      el.style.backgroundColor = bg
      el.style.cursor = 'grab'
      el.title = `WP${pt.idx + 1} (${pt.alt} m AGL) — Kéo để đổi vị trí`
      el.textContent = String(pt.idx + 1)

      const marker = new maplibregl.Marker({ element: el, draggable: true })
        .setLngLat([pt.lng, pt.lat])
        .addTo(map)

      marker.on('dragend', () => {
        const lngLat = marker.getLngLat()
        onMoveRef.current(pt.idx, Number(lngLat.lat.toFixed(6)), Number(lngLat.lng.toFixed(6)))
      })

      markersRef.current.push(marker)
    })
  }, [waypoints, conflicts, defaultAltitude, mapReady])

  // Fly to focusTarget when endpoint is picked from form inputs
  React.useEffect(() => {
    if (!focusTarget || !mapRef.current || !mapReady) return
    mapRef.current.flyTo({ center: [focusTarget.lng, focusTarget.lat], zoom: 15 })
  }, [focusTarget, mapReady])

  async function handleSearch(e?: React.FormEvent) {
    e?.preventDefault()
    const raw = searchQuery.trim()
    if (!raw) return
    setSearchError('')
    setSearchResults([])

    const coord = parseDaNangCoord(raw)
    if (coord) {
      mapRef.current?.flyTo({ center: [coord.lng, coord.lat], zoom: 15 })
      onAddOrPickPoint(coord.lat, coord.lng)
      setSearchQuery('')
      return
    }
    if (/^-?\d+(?:\.\d+)?\s*[,;\s]\s*-?\d+(?:\.\d+)?$/.test(raw)) {
      setSearchError('Tọa độ nằm ngoài phạm vi khu vực Đà Nẵng.')
      return
    }

    setSearching(true)
    try {
      const list = await searchDaNangPlaces(raw)
      if (list.length === 0) {
        setSearchError('Không thấy địa điểm phù hợp tại Đà Nẵng.')
      } else {
        setSearchResults(list)
      }
    } catch {
      setSearchError('Lỗi tra cứu địa điểm. Bạn có thể click trực tiếp lên bản đồ.')
    } finally {
      setSearching(false)
    }
  }

  function handleSelectPlace(place: SearchPlaceResult) {
    const lat = Number(Number(place.lat).toFixed(6))
    const lng = Number(Number(place.lon).toFixed(6))
    const shortLabel = place.display_name.split(',').slice(0, 2).join(',').trim()
    mapRef.current?.flyTo({ center: [lng, lat], zoom: 15 })
    onAddOrPickPoint(lat, lng, shortLabel)
    setSearchResults([])
    setSearchQuery('')
  }

  function handleUseMyLocation() {
    if (!navigator.geolocation) {
      setSearchError('Trình duyệt không hỗ trợ định vị GPS.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6))
        const lng = Number(pos.coords.longitude.toFixed(6))
        if (lat < 15.85 || lat > 16.3 || lng < 107.8 || lng > 108.45) {
          setSearchError('Vị trí GPS hiện tại nằm ngoài phạm vi Đà Nẵng.')
          return
        }
        mapRef.current?.flyTo({ center: [lng, lat], zoom: 15 })
        onAddOrPickPoint(lat, lng, 'Vị trí GPS hiện tại')
      },
      () => setSearchError('Không lấy được vị trí GPS từ trình duyệt.'),
      { enableHighAccuracy: true, timeout: 6000 },
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      {/* Search & quick tools */}
      <div className="relative flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void handleSearch()
                }
              }}
              placeholder="Tìm địa điểm Đà Nẵng hoặc dán lat, lon..."
              className="pr-8 text-xs"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={searching}
            onClick={() => void handleSearch()}
          >
            <Search data-icon="inline-start" />
            Tìm
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            title="Lấy vị trí GPS hiện tại"
            onClick={handleUseMyLocation}
          >
            <LocateFixed data-icon="inline-start" />
            GPS
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            title="Đặt lại lộ trình trên bản đồ"
            onClick={onResetRoute}
          >
            <RotateCcw data-icon="inline-start" />
            Đặt lại
          </Button>
        </div>

        {searchError && <p className="text-xs text-destructive">{searchError}</p>}

        {searchResults.length > 0 && (
          <div className="absolute top-10 left-0 right-0 z-10 max-h-44 overflow-y-auto rounded-lg border bg-popover p-1 shadow-md">
            {searchResults.map((item) => (
              <button
                key={item.place_id}
                type="button"
                onClick={() => handleSelectPlace(item)}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-muted"
              >
                {item.display_name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* MapLibre 2D container */}
      <div className="relative min-h-[340px] w-full flex-1 overflow-hidden rounded-xl border">
        <div ref={containerRef} className="size-full" />
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>Click bản đồ để đặt Điểm đi → Điểm đến → trung gian. Kéo marker để chỉnh.</span>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline">Xanh lá: Điểm đi</Badge>
          <Badge variant="outline">Vàng: Điểm đến</Badge>
          <Badge variant="outline">Đỏ: NFZ / Va chạm</Badge>
        </div>
      </div>
    </div>
  )
}

interface EndpointPlaceFieldProps {
  id: string
  label: string
  placeholder: string
  value: string
  onValueChange: (next: string) => void
  onSelectLocation: (lat: number, lng: number, label: string) => void
}

export function EndpointPlaceField({
  id,
  label,
  placeholder,
  value,
  onValueChange,
  onSelectLocation,
}: EndpointPlaceFieldProps) {
  const [results, setResults] = React.useState<SearchPlaceResult[]>([])
  const [searching, setSearching] = React.useState(false)
  const [open, setOpen] = React.useState(false)
  const skipSearchRef = React.useRef(false)

  async function runLookup(rawText: string, autoPickFirst = false) {
    const q = rawText.trim()
    if (!q) {
      setResults([])
      setOpen(false)
      return
    }
    const coord = parseDaNangCoord(q)
    if (coord) {
      skipSearchRef.current = true
      const coordLabel = `${coord.lat.toFixed(4)}, ${coord.lng.toFixed(4)}`
      onValueChange(coordLabel)
      onSelectLocation(coord.lat, coord.lng, coordLabel)
      setResults([])
      setOpen(false)
      return
    }
    setSearching(true)
    try {
      const list = await searchDaNangPlaces(q)
      if (autoPickFirst && list.length > 0) {
        const first = list[0]
        const shortLabel = first.display_name.split(',').slice(0, 2).join(',').trim()
        skipSearchRef.current = true
        onValueChange(shortLabel)
        onSelectLocation(Number(Number(first.lat).toFixed(6)), Number(Number(first.lon).toFixed(6)), shortLabel)
        setResults([])
        setOpen(false)
      } else {
        setResults(list)
        setOpen(list.length > 0)
      }
    } catch {
      setResults([])
    } finally {
      setSearching(false)
    }
  }

  React.useEffect(() => {
    if (skipSearchRef.current) {
      skipSearchRef.current = false
      return
    }
    const q = value.trim()
    if (q.length < 3 || parseDaNangCoord(q)) {
      setResults([])
      setOpen(false)
      return
    }
    const timer = window.setTimeout(() => {
      void runLookup(q, false)
    }, 450)
    return () => window.clearTimeout(timer)
  }, [value])

  return (
    <div className="relative flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium leading-none">
        {label}
      </label>
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          maxLength={255}
          required
          placeholder={placeholder}
          value={value}
          onChange={(e) => onValueChange(e.target.value)}
          onFocus={() => {
            if (results.length > 0) setOpen(true)
          }}
          onBlur={() => {
            window.setTimeout(() => setOpen(false), 180)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              void runLookup(value, true)
            }
          }}
        />
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          title={`Tìm & ghim ${label} lên bản đồ`}
          disabled={searching}
          onClick={() => void runLookup(value, true)}
        >
          <Search />
        </Button>
      </div>
      {open && results.length > 0 && (
        <div className="absolute top-full left-0 right-0 z-20 mt-1 max-h-44 overflow-y-auto rounded-lg border bg-popover p-1 shadow-md">
          {results.map((item) => {
            const shortLabel = item.display_name.split(',').slice(0, 2).join(',').trim()
            return (
              <button
                key={item.place_id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault()
                  skipSearchRef.current = true
                  onValueChange(shortLabel)
                  onSelectLocation(
                    Number(Number(item.lat).toFixed(6)),
                    Number(Number(item.lon).toFixed(6)),
                    shortLabel,
                  )
                  setResults([])
                  setOpen(false)
                }}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-xs hover:bg-muted"
              >
                {item.display_name}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
