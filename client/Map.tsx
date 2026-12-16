import React, { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { places, corridors, line, type Pair } from '../shared/geo'
import { useT, useData, api, type R } from './ui'
const colours: Record<string, string> = {
  moving: '#087d71',
  stopped: '#d48b1c',
  offline: '#697b82',
}
const coast: Pair[] = [
  [15.6, 80.23],
  [14.9, 80.05],
  [14.35, 80.19],
  [13.72, 80.21],
  [13.42, 80.34],
  [13.09, 80.3],
  [12.67, 80.22],
  [12.2, 80.03],
  [11.94, 79.87],
  [11.61, 79.76],
  [11.23, 79.85],
  [10.92, 79.86],
  [10.32, 79.86],
  [10.26, 79.32],
  [10.02, 79.23],
  [9.76, 79.02],
  [9.28, 79.12],
  [9.16, 78.57],
  [8.99, 78.23],
  [8.5, 78.14],
  [8.07, 77.54],
  [5, 78],
  [5, 100],
  [20, 100],
  [20, 81],
]
export function FleetMap({
  vehicles,
  selected,
  trail = [],
  plan = [],
  road = [],
  onPick,
  focus = false,
}: {
  vehicles: R[]
  selected: string
  trail?: Pair[]
  plan?: Pair[]
  road?: Pair[]
  onPick: (id: string) => void
  focus?: boolean
}) {
  const div = useRef<HTMLDivElement>(null),
    map = useRef<L.Map | null>(null),
    layers = useRef<L.LayerGroup | null>(null),
    base = useRef<L.LayerGroup | null>(null),
    pick = useRef(onPick),
    initial = useRef(false)
  pick.current = onPick
  const [ids, setIds] = useState(true)
  const tags = useRef<HTMLElement[]>([])
  // Hide unit ID labels that would overlap one already shown
  // (the selected vehicle is placed first, so it always shows).
  const declutter = () => {
    // City names count as taken space too.
    const kept: DOMRect[] = Array.from(
      div.current?.querySelectorAll<HTMLElement>('.leaflet-tooltip.place') ||
        [],
    ).map((el) => el.getBoundingClientRect())
    const clash = (r: DOMRect) =>
      kept.some(
        (k) =>
          r.left < k.right + 2 &&
          r.right > k.left - 2 &&
          r.top < k.bottom + 1 &&
          r.bottom > k.top - 1,
      )
    for (const el of tags.current) {
      el.style.visibility = 'visible'
      const gap = el.classList.contains('active') ? 11 : 8,
        w = el.offsetWidth,
        h = el.offsetHeight
      // Try right, left, above, below the dot; hide if all are taken.
      const spots = [
        [gap, -h / 2],
        [-w - gap, -h / 2],
        [-w / 2, -h - gap + 2],
        [-w / 2, gap - 2],
      ]
      let placed = false
      for (const [x, y] of spots) {
        el.style.marginLeft = x + 'px'
        el.style.marginTop = y + 'px'
        const r = el.getBoundingClientRect()
        if (!clash(r)) {
          kept.push(r)
          placed = true
          break
        }
      }
      if (!placed) {
        if (el.classList.contains('active')) {
          // The selected vehicle's label always shows (right of the dot).
          el.style.marginLeft = gap + 'px'
          el.style.marginTop = -h / 2 + 'px'
          kept.push(el.getBoundingClientRect())
        } else el.style.visibility = 'hidden'
      }
    }
  }
  const { lang, t } = useT()
  const cfg = useData(() => api('map/config'), [])
  const tiles = cfg.value?.tiles
  const fit = () => {
    const pts = vehicles
      .filter((v) => v.lat != null)
      .map((v) => [v.lat, v.lon] as Pair)
    if (pts.length)
      map.current?.fitBounds(L.latLngBounds(pts).pad(0.08), {
        maxZoom: 11,
        padding: [18, 18],
        animate: false,
      })
  }
  useEffect(() => {
    const m = L.map(div.current!, {
      zoomControl: false,
      attributionControl: false,
      scrollWheelZoom: false,
      minZoom: 5,
      maxZoom: 16,
      zoomSnap: 0.25,
    }).setView([11.6, 78.7], 7)
    map.current = m
    m.on('zoomend', declutter)
    base.current = L.layerGroup().addTo(m)
    layers.current = L.layerGroup().addTo(m)
    const resize = new ResizeObserver(() => m.invalidateSize())
    resize.observe(div.current!)
    return () => {
      resize.disconnect()
      m.remove()
      map.current = null
      initial.current = false
    }
  }, [])
  useEffect(() => {
    const b = base.current!
    b.clearLayers()
    if (tiles) {
      L.tileLayer('/api/map/tiles/{z}/{x}/{y}.png', { maxZoom: 16 }).addTo(b)
      return
    }
    L.polygon(coast, {
      stroke: false,
      fillColor: '#c6dfe6',
      fillOpacity: 1,
      interactive: false,
    }).addTo(b)
    for (let x = 75; x <= 82; x += 0.5)
      L.polyline(
        [
          [8, x],
          [15, x],
        ],
        { color: '#afc3b9', weight: 0.6, opacity: 0.5, interactive: false },
      ).addTo(b)
    for (let y = 8; y <= 15; y += 0.5)
      L.polyline(
        [
          [y, 75],
          [y, 82],
        ],
        { color: '#afc3b9', weight: 0.6, opacity: 0.5, interactive: false },
      ).addTo(b)
    for (const [a, z] of corridors) {
      const p = line(a, z)
      L.polyline(p, { color: '#c5c8b3', weight: 5, interactive: false }).addTo(
        b,
      )
      L.polyline(p, {
        color: '#fff8dd',
        weight: 2.7,
        interactive: false,
      }).addTo(b)
    }
    for (const [k, p] of Object.entries(places)) {
      const node = document.createElement('span')
      node.textContent = t(k)
      L.circleMarker(p, {
        radius: 2.5,
        color: '#6b776a',
        weight: 1,
        fillOpacity: 1,
        interactive: false,
      })
        .addTo(b)
        .bindTooltip(node, {
          permanent: true,
          direction: 'right',
          offset: [3, -4],
          className: 'place',
        })
    }
  }, [lang, tiles])
  useEffect(() => {
    const m = map.current,
      g = layers.current
    if (!g || !m) return
    g.clearLayers()
    tags.current = []
    if (plan.length)
      L.polyline(plan, {
        color: '#957741',
        weight: 2.6,
        dashArray: '6 6',
        interactive: false,
      }).addTo(g)
    if (road.length)
      L.polyline(road, {
        color: '#6b53a3',
        weight: 3,
        interactive: false,
      }).addTo(g)
    if (trail.length)
      L.polyline(trail, {
        color: '#00685e',
        weight: 4,
        interactive: false,
      }).addTo(g)
    for (const v of [...vehicles].sort(
      (a, b) => Number(a.id === selected) - Number(b.id === selected),
    )) {
      if (v.lat == null) continue
      const active = v.id === selected
      const marker = L.circleMarker([v.lat, v.lon], {
        radius: active ? 8 : 5.5,
        color: active ? '#133c41' : '#fff',
        weight: active ? 3 : 1.8,
        fillColor: colours[v.status],
        fillOpacity: 1,
      }).addTo(g)
      const label = document.createElement('span')
      label.textContent = v.unit + ' · ' + t(v.status)
      marker
        .bindTooltip(label, { direction: 'top' })
        .on('click', () => pick.current(v.id))
      if (ids) {
        // Always-visible unit ID label, edge coloured by status.
        const tag = document.createElement('span')
        tag.textContent = v.unit
        L.marker([v.lat, v.lon], {
          icon: L.divIcon({
            className:
              'unit-tag ' + v.status + (active ? ' active' : ''),
            html: tag,
            iconSize: null as unknown as L.PointExpression,
            iconAnchor: active ? [-11, 8] : [-8, 8],
          }),
          title: v.unit + ' · ' + t(v.status),
          zIndexOffset: active ? 1000 : 0,
        })
          .addTo(g)
          .on('click', () => pick.current(v.id))
        const el = m2el(g)
        if (el) {
          if (active) tags.current.unshift(el)
          else tags.current.push(el)
        }
      }
    }
    if (!initial.current && vehicles.length) {
      fit()
      initial.current = true
    }
    declutter()
  }, [vehicles, selected, trail, plan, road, lang, ids])
  useEffect(() => {
    if (focus) {
      const v = vehicles.find((v) => v.id === selected)
      if (v?.lat != null) map.current?.setView([v.lat, v.lon], 10)
    }
  }, [focus, selected, vehicles.length])
  return (
    <section className="panel map-panel">
      <div className="panel-head">
        <h2>{t('map')}</h2>
        <span className="tag">{t(tiles ? 'baseMap' : 'schematic')}</span>
      </div>
      <div className="map-wrap">
        <div className="map" ref={div} aria-label={t('mapLabel')} />
        <div className="map-tools">
          <button
            aria-label={t('zoomIn')}
            onClick={() => map.current?.zoomIn()}
          >
            +
          </button>
          <button
            aria-label={t('zoomOut')}
            onClick={() => map.current?.zoomOut()}
          >
            −
          </button>
          <button aria-label={t('fit')} title={t('fit')} onClick={fit}>
            ⊡
          </button>
          <button
            className="ids"
            aria-label={t('unitIds')}
            title={t('unitIds')}
            aria-pressed={ids}
            onClick={() => setIds((x) => !x)}
          >
            ID
          </button>
        </div>
        <span className="map-caption">
          {tiles
            ? cfg.value?.credit
            : t('brandRegion') + ' · ' + t('schematic')}
        </span>
      </div>
      <div className="legend">
        {['moving', 'stopped', 'offline'].map((k) => (
          <StatusKey key={k} color={colours[k]} label={t(k)} />
        ))}
        <span className="line-key">{t('planned')}</span>
        <span className="line-key trail">{t('trail')}</span>
      </div>
    </section>
  )
}
// Element of the label marker just added to the group.
function m2el(g: L.LayerGroup) {
  const all = g.getLayers()
  return (all[all.length - 1] as L.Marker).getElement() || null
}
function StatusKey({ color, label }: { color: string; label: string }) {
  return (
    <span>
      <i style={{ background: color }} />
      {label}
    </span>
  )
}
