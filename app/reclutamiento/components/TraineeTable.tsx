'use client'

import { useEffect, useState } from 'react'

// Vista "Por recluta" de la sección de Mentores: un renglón por recluta con
// mentor asignado que asistió al Career Opportunity, con su mentor, región,
// ventas desde ese día y graduación. Tiene filtros PROPIOS (fechas de
// asistencia, mentor, región, ventas) y carga su propia data de
// /api/reclutamiento/reclutas: el filtro principal del dashboard no la afecta.
//
// Las columnas 1ra–4ta venta cuentan VENTAS (un deal = una venta), como todo
// reporte de ventas. Los puntos solo deciden la graduación (Water/PPS ½ hasta
// 2026; desde 2027 por monto), así que alguien puede tener 4 ventas y no haber
// graduado todavía, o graduar en la 5ta.

export type TraineeEstado = 'sin-match' | 'sin-venta' | 'en-progreso' | 'graduado' | 'veterano'

export interface TraineeRowView {
  recruitmentId: string
  nombre: string
  mentor: string | null
  sede: string | null
  source: string | null
  solar: string | null
  reunionMentor: string | null
  salesTeam: string | null
  ventas: string[]
  puntos: number
  graduacion: string | null
  estado: TraineeEstado
}

const BORDER = '#E7ECF6'
const ROWLINE = '#EDF0F5'
const ZEBRA = '#F8FAFD'
const NAVY = '#21274E'
const BLUE = '#1D429B'
const ORANGE = '#F89B24'
const GREY = '#8A8A8F'
const SANS = "'Montserrat', sans-serif"
const SIN_MENTOR = 'Sin mentor'

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function fmt(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  return `${Number(d)} ${MESES[Number(m) - 1]} ${y.slice(2)}`
}

/** 0.5 → "½", 1.5 → "1½", 4 → "4". */
function fmtPts(n: number): string {
  const ent = Math.floor(n)
  const medio = n - ent >= 0.5
  return medio ? (ent ? `${ent}½` : '½') : String(ent)
}

const ESTADO: Record<TraineeEstado, { label: string; color: string; bg: string; title: string }> = {
  'graduado':    { label: 'Graduado',    color: '#B4600A', bg: '#FFF1DE', title: 'Llegó a 4 puntos desde su Solar' },
  'en-progreso': { label: 'En progreso', color: BLUE,      bg: '#EEF3FD', title: 'Tiene ventas desde su Solar pero no llega a 4 puntos' },
  'sin-venta':   { label: 'Sin venta',   color: '#5B6275', bg: '#EFF1F5', title: 'Está en Sales Team pero no tiene ventas desde su Solar' },
  'veterano':    { label: 'Veterano',    color: GREY,      bg: '#F4F5F7', title: 'Ya tenía 4+ puntos antes de este Solar: se había graduado antes' },
  'sin-match':   { label: 'Sin Sales Team', color: GREY,   bg: '#F4F5F7', title: 'No tiene link a Sales Team, así que no se le pueden medir ventas' },
}

function Th({ children, align = 'left', title }: { children: React.ReactNode; align?: 'left' | 'right' | 'center'; title?: string }) {
  return (
    <th title={title} style={{
      textAlign: align, padding: '10px 12px', fontSize: 10.5, fontWeight: 800,
      textTransform: 'uppercase', letterSpacing: '.1em', color: '#fff',
      background: '#2E3866', whiteSpace: 'nowrap', position: 'sticky', top: 0, zIndex: 1,
    }}>{children}</th>
  )
}

function Td({ children, align = 'left', bold, muted, color }: {
  children: React.ReactNode; align?: 'left' | 'right' | 'center'; bold?: boolean; muted?: boolean; color?: string
}) {
  return (
    <td style={{
      textAlign: align, padding: '9px 12px', fontSize: 12.5,
      color: color ?? (muted ? GREY : NAVY), fontWeight: bold ? 700 : 500,
      borderBottom: `1px solid ${ROWLINE}`, whiteSpace: 'nowrap',
    }}>{children}</td>
  )
}

export interface RangoReclutas { from: string; to: string }

type FiltroVentas = '' | 'sin' | '1' | '2' | '3' | '4' | 'grad'
const FILTRO_VENTAS: Array<{ v: FiltroVentas; label: string }> = [
  { v: '',     label: 'Todas las ventas' },
  { v: 'sin',  label: 'Sin venta' },
  { v: '1',    label: 'Con 1ra venta' },
  { v: '2',    label: 'Con 2da venta' },
  { v: '3',    label: 'Con 3ra venta' },
  { v: '4',    label: 'Con 4ta venta' },
  { v: 'grad', label: 'Graduados (4 pts)' },
]

function pasaVentas(r: TraineeRowView, f: FiltroVentas): boolean {
  if (!f) return true
  if (f === 'sin') return r.ventas.length === 0
  if (f === 'grad') return r.estado === 'graduado'
  return r.ventas.length >= Number(f)
}

interface ReclutasResponse {
  from: string
  to: string
  rows: TraineeRowView[]
  outcomesDisponibles: boolean
}

interface TraineeTableProps {
  /** Rango de asistencia al Career Opportunity. Independiente del filtro principal. */
  rango: RangoReclutas
  onRangoChange: (r: RangoReclutas) => void
  mentor: string
  onMentorChange: (m: string) => void
}

const SIN_REGION = 'Sin sede'

const SELECT: React.CSSProperties = {
  border: `1px solid ${BORDER}`, borderRadius: 999, padding: '7px 12px', fontSize: 12.5,
  fontFamily: SANS, color: NAVY, fontWeight: 600, background: '#fff',
}
const LABEL: React.CSSProperties = {
  fontSize: 10.5, fontWeight: 800, letterSpacing: '.12em', color: '#3A4156', textTransform: 'uppercase',
}

export default function TraineeTable({ rango, onRangoChange, mentor, onMentorChange }: TraineeTableProps) {
  const [region, setRegion] = useState('')
  const [ventas, setVentas] = useState<FiltroVentas>('')
  // loading se deriva de qué rango está cargado, sin setState dentro del effect.
  const [data, setData] = useState<ReclutasResponse | null>(null)
  const [error, setError] = useState<{ key: string; msg: string } | null>(null)
  const key = `${rango.from}|${rango.to}`
  const valido = Boolean(rango.from && rango.to && rango.from <= rango.to)
  const loading = valido && (data ? `${data.from}|${data.to}` : '') !== key && error?.key !== key

  useEffect(() => {
    if (!valido) return
    const ctrl = new AbortController()
    fetch(`/api/reclutamiento/reclutas?from=${rango.from}&to=${rango.to}`, { signal: ctrl.signal })
      .then(async res => {
        const j = await res.json()
        if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`)
        setData(j as ReclutasResponse)
      })
      .catch(err => {
        if ((err as Error).name !== 'AbortError') setError({ key: `${rango.from}|${rango.to}`, msg: (err as Error).message })
      })
    return () => ctrl.abort()
  }, [rango.from, rango.to, valido])

  const rows = data?.rows ?? []
  const dash = data ? !data.outcomesDisponibles : false

  // El mentor elegido desde la tabla puede no tener reclutas en este rango: se
  // deja en la lista para que el select no quede en blanco.
  const mentores = [...new Set([...rows.map(r => r.mentor ?? SIN_MENTOR), ...(mentor ? [mentor] : [])])]
    .sort((a, b) => a.localeCompare(b, 'es'))
  const regiones = [...new Set(rows.map(r => r.sede || SIN_REGION))]
    .sort((a, b) => Number(a === SIN_REGION) - Number(b === SIN_REGION) || a.localeCompare(b, 'es'))
  const vis = rows.filter(r =>
    (!mentor || (r.mentor ?? SIN_MENTOR) === mentor) &&
    (!region || (r.sede || SIN_REGION) === region) &&
    pasaVentas(r, ventas))

  const conVenta = vis.filter(r => r.ventas.length >= 1).length
  const con2 = vis.filter(r => r.ventas.length >= 2).length
  const con4 = vis.filter(r => r.ventas.length >= 4).length
  const graduados = vis.filter(r => r.estado === 'graduado').length
  const hayFiltros = Boolean(mentor || region || ventas)

  return (
    <>
      <div style={{
        display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12, fontFamily: SANS,
        background: '#F6F8FD', border: `1px solid ${BORDER}`, borderRadius: 16, padding: '10px 14px',
      }}>
        <span style={LABEL} title="Fecha en que asistió al Career Opportunity (Solar Academy). Este filtro es solo de esta sección; el filtro de arriba no la afecta.">
          Asistió al Career Opp.
        </span>
        <input type="date" value={rango.from} max={rango.to || undefined} aria-label="Desde"
          onChange={e => onRangoChange({ ...rango, from: e.target.value })} style={SELECT} />
        <span style={{ color: GREY, fontSize: 12 }}>a</span>
        <input type="date" value={rango.to} min={rango.from || undefined} aria-label="Hasta"
          onChange={e => onRangoChange({ ...rango, to: e.target.value })} style={SELECT} />

        <span style={{ width: 1, height: 22, background: 'rgba(33,39,78,.14)', margin: '0 4px' }} />

        <select value={mentor} onChange={e => onMentorChange(e.target.value)} aria-label="Filtrar por mentor" style={{ ...SELECT, maxWidth: 240 }}>
          <option value="">Todos los mentores</option>
          {mentores.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <select value={region} onChange={e => setRegion(e.target.value)} aria-label="Filtrar por región" style={{ ...SELECT, maxWidth: 200 }}>
          <option value="">Todas las regiones</option>
          {regiones.map(g => <option key={g} value={g}>{g}</option>)}
        </select>
        <select value={ventas} onChange={e => setVentas(e.target.value as FiltroVentas)} aria-label="Filtrar por ventas"
          disabled={dash} style={{ ...SELECT, maxWidth: 200 }}>
          {FILTRO_VENTAS.map(o => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        {hayFiltros && (
          <button
            onClick={() => { onMentorChange(''); setRegion(''); setVentas('') }}
            style={{ border: 'none', background: 'transparent', color: BLUE, fontWeight: 700, fontSize: 12, cursor: 'pointer', fontFamily: SANS }}
          >Limpiar</button>
        )}
      </div>

      <p style={{ fontSize: 12.5, color: GREY, fontWeight: 600, margin: '0 0 14px', fontFamily: SANS }}>
        {loading && !data ? 'Cargando…' : <>
          <strong style={{ color: NAVY }}>{vis.length}</strong> recluta{vis.length === 1 ? '' : 's'} con mentor
          {!dash && <>
            {' · '}<strong style={{ color: NAVY }}>{conVenta}</strong> con 1ra venta
            {' · '}<strong style={{ color: NAVY }}>{con2}</strong> con 2da
            {' · '}<strong style={{ color: NAVY }}>{con4}</strong> con 4ta
            {' · '}<strong style={{ color: ORANGE }}>{graduados}</strong> graduado{graduados === 1 ? '' : 's'}
          </>}
          {loading && <span style={{ marginLeft: 8, color: BLUE }}>· actualizando…</span>}
        </>}
      </p>

      {error?.key === key ? (
        <p style={{ color: '#C0392B', fontSize: 13 }}>No se pudo cargar la lista: {error.msg}</p>
      ) : !valido ? (
        <p style={{ color: GREY, fontSize: 13 }}>Elige un rango válido: la fecha inicial no puede ser después de la final.</p>
      ) : !data ? null : !vis.length ? (
        <p style={{ color: GREY, fontSize: 13 }}>
          {rows.length ? 'Ningún recluta cuadra con estos filtros.' : 'Nadie con mentor asistió al Career Opportunity en este rango.'}
        </p>
      ) : (
      <div style={{ overflow: 'auto', maxHeight: 560, border: `1px solid ${BORDER}`, borderRadius: 16 }}>
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, minWidth: 1100 }}>
          <thead>
            <tr>
              <Th>Recluta</Th>
              <Th>Mentor</Th>
              <Th>Región</Th>
              <Th title="Fecha en que asistió al Career Opportunity (Solar Academy). Las ventas se cuentan desde aquí.">Career Opp.</Th>
              <Th title="Fecha de «Reunión con mentor» en Zoho">Reunión</Th>
              <Th title="Creado en Sales Team">Sales Team</Th>
              <Th title="Fecha de la primera venta desde el Solar">1ra venta</Th>
              <Th title="Fecha de la segunda venta desde el Solar">2da venta</Th>
              <Th title="Fecha de la tercera venta desde el Solar">3ra venta</Th>
              <Th title="Fecha de la cuarta venta desde el Solar">4ta venta</Th>
              <Th align="right" title="Ventas activas desde el Solar (un deal = una venta)">Ventas</Th>
              <Th align="right" title="Puntos de graduación desde el Solar: Water/PPS ½ y lo demás 1 hasta 2026; desde 2027, $10,000+ vale 1 y menos ½">Puntos</Th>
              <Th>Estado</Th>
            </tr>
          </thead>
          <tbody>
            {vis.map((r, i) => {
              const e = ESTADO[r.estado]
              const extra = r.ventas.length - 4
              return (
                <tr key={r.recruitmentId} style={{ background: i % 2 ? ZEBRA : '#fff' }}>
                  <td style={{ padding: '9px 12px', borderBottom: `1px solid ${ROWLINE}`, whiteSpace: 'nowrap' }}>
                    <span style={{ display: 'block', fontSize: 12.5, fontWeight: 700, color: NAVY }}>{r.nombre}</span>
                    <span style={{ fontSize: 10.5, color: GREY }}>{r.source ?? '—'}</span>
                  </td>
                  <Td muted={!r.mentor}>{r.mentor ?? SIN_MENTOR}</Td>
                  <Td muted={!r.sede || r.sede === SIN_REGION}>{r.sede || SIN_REGION}</Td>
                  <Td>{fmt(r.solar)}</Td>
                  <Td muted={!r.reunionMentor}>{fmt(r.reunionMentor)}</Td>
                  <Td muted={!r.salesTeam}>{fmt(r.salesTeam)}</Td>
                  {[0, 1, 2, 3].map(k => (
                    <Td key={k} muted={dash || !r.ventas[k]} bold={k === 0 && Boolean(r.ventas[k])}>
                      {dash ? '—' : fmt(r.ventas[k])}
                      {k === 3 && extra > 0 && !dash && (
                        <span title={`${extra} venta${extra === 1 ? '' : 's'} más después de la 4ta`}
                          style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, color: BLUE }}>+{extra}</span>
                      )}
                    </Td>
                  ))}
                  <Td align="right" bold muted={dash || !r.ventas.length}>{dash ? '—' : r.ventas.length}</Td>
                  <Td align="right" bold color={!dash && r.puntos >= 4 ? ORANGE : undefined} muted={dash || !r.puntos}>
                    {dash ? '—' : fmtPts(r.puntos)}
                  </Td>
                  <td style={{ padding: '9px 12px', borderBottom: `1px solid ${ROWLINE}`, whiteSpace: 'nowrap' }}>
                    {dash ? <span style={{ color: GREY, fontSize: 12.5 }}>—</span> : (
                      <span title={e.title} style={{
                        display: 'inline-block', fontSize: 11, fontWeight: 700, color: e.color, background: e.bg,
                        borderRadius: 999, padding: '3px 10px', fontFamily: SANS,
                      }}>
                        {e.label}{r.estado === 'graduado' && r.graduacion ? ` · ${fmt(r.graduacion)}` : ''}
                      </span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      )}

      <p style={{ fontSize: 10.5, color: GREY, marginTop: 12, lineHeight: 1.5, fontFamily: SANS }}>
        Esta lista tiene sus propios filtros: el filtro de arriba del dashboard no la afecta. Son los
        reclutas con mentor asignado que asistieron al Career Opportunity en el rango elegido. Las columnas de
        <strong> 1ra a 4ta venta</strong> y <strong>Ventas</strong> cuentan ventas: un deal activo
        es una venta, sin on hold, canceladas ni Service, y solo desde que asistió. «Con 2da venta» incluye
        a los que ya van por la 3ra o más. <strong>Puntos</strong> y
        <strong> Estado</strong> usan la regla de graduación: hasta 2026, Water y PPS valen ½ y lo demás 1;
        desde 2027, $10,000 o más vale 1 y menos ½. Por eso alguien puede tener 4 ventas y seguir en
        progreso. Un <strong>veterano</strong> ya tenía 4+ puntos antes de este Solar.
      </p>
    </>
  )
}
