'use client'

import { useEffect, useState } from 'react'
import SectionHead, { CARD_STYLE } from '@/components/SectionHead'

interface Resumen {
  mes: string
  label: string
  asalariados: { ventas: number; vendedores: number; excluidasPorPeriodo: number }
  canales: { ventas: number; porCanal: { canal: string; ventas: number }[] }
  graduados: { cuentan: number; veteranosQueCuentan: number; noCuentan: number }
}

const NAVY = '#21274E'
const BLUE = '#1D429B'
const ORANGE = '#F89B24'
const MUTED = '#6B7085'

function href(mes: string, reporte: string) {
  return `/api/comisiones/export?mes=${mes}&reporte=${reporte}`
}

function mesActual() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function DownloadButton({ url, label, primary }: { url: string; label: string; primary?: boolean }) {
  return (
    <a
      href={url}
      download
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 8,
        padding: primary ? '12px 22px' : '9px 16px',
        borderRadius: 999,
        fontWeight: 700, fontSize: primary ? 14 : 13,
        background: primary ? ORANGE : '#FFFFFF',
        color: primary ? '#FFFFFF' : BLUE,
        border: primary ? 'none' : `1.5px solid ${BLUE}`,
        boxShadow: primary ? '0 6px 16px rgba(248,155,36,.35)' : 'none',
        textDecoration: 'none', whiteSpace: 'nowrap',
      }}
    >
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M5 21h14" />
      </svg>
      {label}
    </a>
  )
}

function ReportCard({ title, desc, big, sub, url, loading }: {
  title: string; desc: string; big: number | null; sub: string | null; url: string; loading: boolean
}) {
  return (
    <div style={{ ...CARD_STYLE, padding: '24px 26px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <p style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: BLUE }}>{title}</p>
      <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 46, lineHeight: 1, color: NAVY, minHeight: 46 }}>
        {loading ? <span style={{ color: '#C9CCD6' }}>—</span> : big ?? '—'}
      </div>
      <p style={{ fontSize: 12.5, color: MUTED, lineHeight: 1.45, minHeight: 36 }}>{loading ? 'Cargando…' : sub}</p>
      <p style={{ fontSize: 12, color: MUTED, lineHeight: 1.45, flex: 1 }}>{desc}</p>
      <div><DownloadButton url={url} label="Descargar Excel" /></div>
    </div>
  )
}

export default function ComisionesClient({ initMes }: { initMes: string }) {
  const [mes, setMes] = useState(initMes)
  // El resultado se guarda con su mes: "cargando" = el último resultado no es
  // del mes elegido. Así el effect solo hace setState en los callbacks.
  const [result, setResult] = useState<{ mes: string; data: Resumen | null; error: string | null } | null>(null)

  useEffect(() => {
    let cancel = false
    fetch(`/api/comisiones/resumen?mes=${mes}`)
      .then(async r => {
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? `HTTP ${r.status}`)
        return r.json() as Promise<Resumen>
      })
      .then(d => { if (!cancel) setResult({ mes, data: d, error: null }) })
      .catch(e => { if (!cancel) setResult({ mes, data: null, error: String(e?.message ?? e) }) })
    return () => { cancel = true }
  }, [mes])

  const loading = result?.mes !== mes
  const data = loading ? null : result.data
  const error = loading ? null : result.error

  const a = data?.asalariados, c = data?.canales, g = data?.graduados

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', fontFamily: "'Montserrat', sans-serif", color: NAVY }}>
      <div style={{ ...CARD_STYLE, marginBottom: 20 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 20, alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <div style={{ flex: '1 1 320px' }}>
            <SectionHead eyebrow="Reportes privados" title="Comisiones" />
            <p style={{ fontSize: 13, color: MUTED, marginTop: -8, maxWidth: 520 }}>
              Ventas activas por fecha de cierre (sin On Hold, canceladas ni Service). Cada reporte se descarga en Excel
              listo para enviar; el completo trae los tres en pestañas.
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 11, fontWeight: 700, letterSpacing: '0.1em', textTransform: 'uppercase', color: MUTED }}>
              Mes
              <input
                type="month"
                value={mes}
                max={mesActual()}
                onChange={e => e.target.value && setMes(e.target.value)}
                style={{ padding: '10px 14px', borderRadius: 12, border: '1.5px solid #E4E5E9', fontSize: 14, fontWeight: 600, color: NAVY, background: '#FFFFFF', fontFamily: 'inherit' }}
              />
            </label>
            <DownloadButton url={href(mes, 'todo')} label="Descargar reporte completo" primary />
          </div>
        </div>
        {error && (
          <p style={{ marginTop: 16, fontSize: 13, color: '#E0334B' }}>No se pudo cargar la vista previa: {error}. Las descargas igual pueden funcionar.</p>
        )}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 20 }}>
        <ReportCard
          title="Ventas de Asalariados"
          big={a?.ventas ?? null}
          sub={a ? `${a.vendedores} vendedores · ${a.excluidasPorPeriodo} ventas excluidas por entrar/salir del programa en el mes` : null}
          desc="Ventas propias de cada asalariado, todos los productos y regiones, solo las cerradas dentro de su periodo en el programa."
          url={href(mes, 'asalariados')}
          loading={loading}
        />
        <ReportCard
          title="Canales Full Commission"
          big={c?.ventas ?? null}
          sub={c ? c.porCanal.map(x => `${x.canal}: ${x.ventas}`).join(' · ') : null}
          desc="Booth Malls, Home Depot, Cambaceo y Booth Independiente según Channel Info, de vendedores que no eran asalariados al cerrar la venta."
          url={href(mes, 'canales')}
          loading={loading}
        />
        <ReportCard
          title="Graduados"
          big={g?.cuentan ?? null}
          sub={g ? `${g.veteranosQueCuentan} veteranos re-promovidos incluidos · ${g.noCuentan} veteranos no cuentan` : null}
          desc="Vendedores que llegaron a 4 puntos de venta desde el Solar Academy en el mes."
          url={href(mes, 'graduados')}
          loading={loading}
        />
      </div>
    </div>
  )
}
