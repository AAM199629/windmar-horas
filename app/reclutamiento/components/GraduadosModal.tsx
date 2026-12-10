'use client'

// Detalle del KPI "Graduados · 4 puntos": quién graduó en el rango, con qué
// mentor, de qué Solar venía y las ventas (contadas desde ese Solar) con las
// que llegó a 4 puntos, con lo que vale cada una. Se abre al hacer clic en la tarjeta.

import { useEffect, useState } from 'react'
import type { GraduadosView, GraduadoRowView } from './GraduadosTable'

const NAVY = '#21274E'
const BLUE = '#1D429B'
const ORANGE = '#F89B24'
const GREY = '#8A8A8F'
const BORDER = '#E7ECF6'
const ROWLINE = '#EDF0F5'
const SANS = "'Montserrat', sans-serif"
const DISPLAY = "'Bebas Neue', sans-serif"

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function fmt(iso: string | null): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  return `${Number(d)} ${MESES[Number(m) - 1]} ${y.slice(2)}`
}

function fmtLag(d: number): string {
  if (d < 45) return `${d} días`
  const meses = Math.round(d / 30.4)
  return meses < 24 ? `${meses} mes${meses === 1 ? '' : 'es'}` : `${(d / 365).toFixed(1)} años`
}

/** 0.5 → "½", 1.5 → "1½", 4 → "4". */
function fmtPts(n: number): string {
  const ent = Math.floor(n)
  const medio = n - ent >= 0.5
  return medio ? (ent ? `${ent}½` : '½') : String(ent)
}

const money = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })

export default function GraduadosModal({ data, onClose }: { data: GraduadosView; onClose: () => void }) {
  const [abierto, setAbierto] = useState<string | null>(null)
  const [mentor, setMentor] = useState('')

  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', h); document.body.style.overflow = prev }
  }, [onClose])

  const mentores = [...new Set(data.rows.map(r => r.mentor ?? 'Sin mentor'))].sort((a, b) => a.localeCompare(b, 'es'))
  const rows = mentor ? data.rows.filter(r => (r.mentor ?? 'Sin mentor') === mentor) : data.rows

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Graduados del período"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
      style={{
        position: 'fixed', inset: 0, zIndex: 100, background: 'rgba(17,22,48,.45)',
        backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 16, fontFamily: SANS,
      }}
    >
      <div style={{
        background: '#fff', borderRadius: 22, width: '100%', maxWidth: 920, maxHeight: '88vh',
        display: 'flex', flexDirection: 'column', boxShadow: '0 24px 60px rgba(17,22,48,.30)', overflow: 'hidden',
      }}>
        {/* Encabezado */}
        <div style={{ padding: '20px 24px 14px', borderBottom: `1px solid ${BORDER}`, display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          <div style={{ flex: 1 }}>
            <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.14em', textTransform: 'uppercase', color: BLUE, margin: 0 }}>
              Graduados · 4 puntos
            </p>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginTop: 4, flexWrap: 'wrap' }}>
              <span style={{ fontFamily: DISPLAY, fontSize: 40, lineHeight: 1, color: NAVY }}>{rows.length}</span>
              <span style={{ fontSize: 12.5, color: GREY, fontWeight: 600 }}>
                del {fmt(data.from)} al {fmt(data.to)}
                {data.diasMedianos !== null && <> · mediana {data.diasMedianos} días desde su Solar</>}
              </span>
            </div>
          </div>
          <select
            value={mentor}
            onChange={e => setMentor(e.target.value)}
            aria-label="Filtrar por mentor"
            style={{
              border: `1px solid ${BORDER}`, borderRadius: 999, padding: '7px 12px', fontSize: 12.5,
              fontFamily: SANS, color: NAVY, fontWeight: 600, background: '#fff', maxWidth: 240,
            }}
          >
            <option value="">Todos los mentores</option>
            {mentores.map(m => <option key={m} value={m}>{m}</option>)}
          </select>
          <button
            onClick={onClose}
            aria-label="Cerrar"
            style={{ border: 'none', background: '#F2F4FA', borderRadius: 999, width: 34, height: 34, cursor: 'pointer', color: NAVY, fontSize: 18, lineHeight: 1 }}
          >×</button>
        </div>

        {/* Lista */}
        <div style={{ overflowY: 'auto', padding: '8px 24px 20px' }}>
          {!rows.length && (
            <p style={{ color: GREY, fontSize: 13, padding: '24px 0' }}>Nadie llegó a 4 puntos en este rango.</p>
          )}
          {rows.map(r => (
            <Persona key={r.memberId} r={r} open={abierto === r.memberId}
              onToggle={() => setAbierto(a => (a === r.memberId ? null : r.memberId))} />
          ))}
          <p style={{ fontSize: 11, color: GREY, lineHeight: 1.6, marginTop: 14 }}>
            Las ventas se cuentan desde el Solar de cada persona; solo cuentan ventas activas (sin
            on hold ni canceladas) y Service no cuenta. Hasta 2026, Water y PPS valen ½ punto y lo
            demás 1; desde 2027, $10,000 o más vale 1 y menos vale ½. La promoción en Zoho sale como
            referencia.
            {data.veteranos > 0 && <> No se incluyen {data.veteranos} veterano{data.veteranos === 1 ? '' : 's'} que ya tenían 4+ puntos antes de su Solar.</>}
          </p>
        </div>
      </div>
    </div>
  )
}

function Persona({ r, open, onToggle }: { r: GraduadoRowView; open: boolean; onToggle: () => void }) {
  return (
    <div style={{ borderBottom: `1px solid ${ROWLINE}` }}>
      <button
        onClick={onToggle}
        aria-expanded={open}
        style={{
          width: '100%', display: 'grid', gridTemplateColumns: 'minmax(160px, 2fr) minmax(140px, 1.6fr) 1fr 1fr 20px',
          gap: 12, alignItems: 'center', padding: '13px 4px', border: 'none', background: 'transparent',
          cursor: 'pointer', textAlign: 'left', fontFamily: SANS,
        }}
      >
        <span>
          <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, color: NAVY }}>{r.nombre}</span>
          <span style={{ fontSize: 11, color: GREY }}>{[r.rol, r.sede, r.source].filter(Boolean).join(' · ') || '—'}</span>
        </span>
        <span>
          <span style={{ display: 'block', fontSize: 10, fontWeight: 800, letterSpacing: '.1em', color: GREY, textTransform: 'uppercase' }}>Mentor</span>
          <span style={{ fontSize: 12.5, color: r.mentor ? NAVY : GREY, fontWeight: 600 }}>{r.mentor ?? 'Sin mentor'}</span>
        </span>
        <span>
          <span style={{ display: 'block', fontSize: 10, fontWeight: 800, letterSpacing: '.1em', color: GREY, textTransform: 'uppercase' }}>Solar</span>
          <span style={{ fontSize: 12.5, color: NAVY, fontWeight: 600 }}>{fmt(r.solar)}</span>
        </span>
        <span>
          <span style={{ display: 'block', fontSize: 10, fontWeight: 800, letterSpacing: '.1em', color: GREY, textTransform: 'uppercase' }}>Llegó a 4 pts</span>
          <span style={{ fontSize: 12.5, color: ORANGE, fontWeight: 700 }}>{fmt(r.graduacion)}</span>
          <span style={{ fontSize: 11, color: GREY }}> · {fmtLag(r.diasDesdeSolar)}</span>
        </span>
        <span style={{ color: GREY, fontSize: 11, transition: 'transform .2s', transform: open ? 'rotate(180deg)' : 'none' }}>▾</span>
      </button>

      {open && (
        <div style={{ padding: '0 4px 16px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: '#F4F6FC' }}>
                {['#', 'Fecha', 'Pipeline', 'Pts', 'Acum.', 'Stage', 'Sistema', 'Monto', ''].map((h, i) => (
                  <th key={i} style={{
                    textAlign: (i >= 3 && i <= 4) || (i >= 6 && i <= 7) ? 'right' : 'left', padding: '7px 10px', fontSize: 10,
                    fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase', color: '#3A4156',
                  }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {r.ventas.map(v => (
                <tr key={v.dealId || v.n} style={{ borderBottom: `1px solid ${ROWLINE}` }}>
                  <td style={{ padding: '7px 10px', fontWeight: 700, color: NAVY }}>{v.n}</td>
                  <td style={{ padding: '7px 10px', color: NAVY }}>{fmt(v.fecha)}</td>
                  <td style={{ padding: '7px 10px', color: NAVY }}>{v.pipeline ?? '—'}</td>
                  <td style={{ padding: '7px 10px', color: v.puntos < 1 ? GREY : NAVY, textAlign: 'right', fontWeight: 700 }}>{fmtPts(v.puntos)}</td>
                  <td style={{ padding: '7px 10px', textAlign: 'right', fontWeight: 700, color: v.acumulado >= 4 ? ORANGE : NAVY }}>{fmtPts(v.acumulado)}</td>
                  <td style={{ padding: '7px 10px', color: NAVY }}>{v.stage ?? '—'}</td>
                  <td style={{ padding: '7px 10px', color: NAVY, textAlign: 'right' }}>{v.kw !== null ? `${v.kw.toLocaleString('en-US', { maximumFractionDigits: 2 })} kW` : '—'}</td>
                  <td style={{ padding: '7px 10px', color: NAVY, textAlign: 'right' }}>{money(v.monto)}</td>
                  <td style={{ padding: '7px 10px', textAlign: 'right' }}>
                    {v.linkCrm
                      ? <a href={v.linkCrm} target="_blank" rel="noreferrer" style={{ color: BLUE, fontWeight: 700, fontSize: 11.5 }}>Zoho ↗</a>
                      : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p style={{ fontSize: 11, color: GREY, margin: '8px 0 0' }}>
            Promoción a Consultor en Zoho: {fmt(r.promocionZoho)}
          </p>
        </div>
      )}
    </div>
  )
}
