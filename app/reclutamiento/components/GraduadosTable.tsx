'use client'

// Graduados del período = reclutas que llegaron a 4 puntos de venta (contados desde
// su Solar) dentro del rango. Se cuenta por la FECHA DE ESA VENTA, no por la
// cohorte del Solar como el resto del dashboard: llegar a 4 puntos toma meses,
// así que anclado al Solar casi nadie aparecería en su propio mes.
//
// "Promoción Zoho" es consultor_start_date, solo de referencia: la mediana
// entre la 4ta venta y la promoción es 0 días, pero hay promovidos sin ventas y
// gente con 4 ventas a la que nunca se le registró la fecha.

export interface GraduadoRowView {
  memberId: string
  nombre: string
  graduacion: string
  promocionZoho: string | null
  rol: string | null
  solar: string
  diasDesdeSolar: number
  source: string | null
  sede: string | null
  mentor: string | null
  ventas: Array<{
    n: number; fecha: string; dealId: string; stage: string | null
    pipeline: string | null; puntos: number; acumulado: number
    monto: number | null; kw: number | null; baterias: number | null; linkCrm: string | null
  }>
}

export interface GraduadosView {
  from: string
  to: string
  rows: GraduadoRowView[]
  diasMedianos: number | null
  excluidosPorFiltro: number
  veteranos: number
}

const ROWLINE = '#EDF0F5'
const ZEBRA = '#F8FAFD'
const BORDER = '#E7ECF6'
const NAVY = '#21274E'
const GREY = '#8A8A8F'

function Th({ children, align = 'left', title }: {
  children: React.ReactNode; align?: 'left' | 'right'; title?: string
}) {
  return (
    <th title={title} style={{
      textAlign: align, padding: '10px 12px', fontSize: 10.5, fontWeight: 800,
      textTransform: 'uppercase', letterSpacing: '.1em', color: '#fff',
      background: '#2E3866', whiteSpace: 'nowrap',
    }}>{children}</th>
  )
}

function Td({ children, align = 'left', bold, muted }: {
  children: React.ReactNode; align?: 'left' | 'right'; bold?: boolean; muted?: boolean
}) {
  return (
    <td style={{
      textAlign: align, padding: '9px 12px', fontSize: 12.5,
      color: muted ? GREY : NAVY, fontWeight: bold ? 700 : 500,
      borderBottom: `1px solid ${ROWLINE}`, whiteSpace: 'nowrap',
    }}>{children}</td>
  )
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

function fmt(iso: string | null): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  return `${Number(d)} ${MESES[Number(m) - 1]} ${y.slice(2)}`
}

/** Días → una lectura humana. El rango real va de 1 día a 3 años. */
function fmtLag(d: number | null): string {
  if (d === null) return '—'
  if (d < 45) return `${d} d`
  const meses = Math.round(d / 30.4)
  return meses < 24 ? `${meses} mes${meses === 1 ? '' : 'es'}` : `${(d / 365).toFixed(1)} años`
}

export default function GraduadosTable({ data }: { data: GraduadosView }) {
  if (!data.rows.length) {
    return (
      <p style={{ color: GREY, fontSize: 13, lineHeight: 1.6 }}>
        Nadie llegó a 4 puntos entre el {fmt(data.from)} y el {fmt(data.to)}.
        {data.excluidosPorFiltro > 0 && (
          <> Hay {data.excluidosPorFiltro} graduado{data.excluidosPorFiltro === 1 ? '' : 's'} en
          el período que los filtros de sede/source dejaron fuera.</>
        )}
      </p>
    )
  }

  return (
    <>
      <div style={{ overflowX: 'auto', border: `1px solid ${BORDER}`, borderRadius: 16 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
          <thead>
            <tr>
              <Th>Nombre</Th>
              <Th title="Fecha de la venta con la que llegó a 4 puntos desde el Solar. Es el eje de esta tabla.">Llegó a 4 pts</Th>
              <Th title="Fecha del Solar Academy desde el que se cuentan sus ventas.">Solar</Th>
              <Th align="right" title="Tiempo entre el Solar y los 4 puntos">Tardó</Th>
              <Th title="Promoción a Consultor registrada en Zoho (consultor_start_date). Solo de referencia.">Promoción Zoho</Th>
              <Th>Source</Th>
              <Th>Sede</Th>
              <Th>Mentor</Th>
            </tr>
          </thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={r.memberId} style={{ background: i % 2 ? ZEBRA : '#fff' }}>
                <Td bold>{r.nombre}</Td>
                <Td>{fmt(r.graduacion)}</Td>
                <Td>{fmt(r.solar)}</Td>
                <Td align="right">{fmtLag(r.diasDesdeSolar)}</Td>
                <Td muted={!r.promocionZoho}>{fmt(r.promocionZoho)}</Td>
                <Td muted={!r.source}>{r.source ?? '—'}</Td>
                <Td muted={!r.sede}>{r.sede ?? '—'}</Td>
                <Td muted={!r.mentor}>{r.mentor ?? '—'}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(data.excluidosPorFiltro > 0 || data.veteranos > 0) && (
        <p style={{ marginTop: 12, fontSize: 11.5, color: GREY, lineHeight: 1.6 }}>
          {data.veteranos > 0 && (
            <>
              No se cuentan {data.veteranos} veterano{data.veteranos === 1 ? '' : 's'} que volvieron
              a pasar por el Solar: ya tenían 4+ puntos antes, así que se habían graduado antes.{' '}
            </>
          )}
          {data.excluidosPorFiltro > 0 && (
            <>
              Otros {data.excluidosPorFiltro} llegaron a 4 puntos en el período pero no cuadran
              con los filtros activos.
            </>
          )}
        </p>
      )}
    </>
  )
}
