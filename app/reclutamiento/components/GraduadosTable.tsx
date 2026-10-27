'use client'

// Graduados del período, contados por la FECHA DE GRADUACIÓN — no por la
// cohorte del Solar como el resto del dashboard.
//
// La columna "Solar" es la que justifica que esta tabla exista: casi ninguno
// graduó el mismo mes en que tomó el Solar. Mediana de 103 días sobre los 43
// graduados de 2026 con record de reclutamiento, y solo 2 de esos 43 cayeron en
// el mismo mes. Si esta tabla se anclara al Solar como el funnel, septiembre
// 2026 mostraría 3 en vez de los 5 que de verdad graduaron.

export interface GraduadoRowView {
  memberId: string
  nombre: string
  graduacion: string
  rol: string | null
  solar: string | null
  diasDesdeSolar: number | null
  source: string | null
  sede: string | null
  mentor: string | null
}

export interface GraduadosView {
  from: string
  to: string
  rows: GraduadoRowView[]
  diasMedianos: number | null
  sinRecord: number
  excluidosPorFiltro: number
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
        Nadie graduó entre el {fmt(data.from)} y el {fmt(data.to)}.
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
              <Th title="Fecha de promoción a Consultor (consultor_start_date). Es el eje de esta tabla.">Graduación</Th>
              <Th title="Fecha del Solar Academy al que asistió. Casi nunca cae en el mismo mes que la graduación.">Solar</Th>
              <Th align="right" title="Tiempo entre el Solar y la promoción a Consultor">Tardó</Th>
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
                <Td muted={!r.solar}>{fmt(r.solar)}</Td>
                <Td align="right" muted={r.diasDesdeSolar === null}>{fmtLag(r.diasDesdeSolar)}</Td>
                <Td muted={!r.source}>{r.source ?? '—'}</Td>
                <Td muted={!r.sede}>{r.sede ?? '—'}</Td>
                <Td muted={!r.mentor}>{r.mentor ?? '—'}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {(data.sinRecord > 0 || data.excluidosPorFiltro > 0) && (
        <p style={{ marginTop: 12, fontSize: 11.5, color: GREY, lineHeight: 1.6 }}>
          {data.sinRecord > 0 && (
            <>
              {data.sinRecord} de ellos no tiene record en Sales Recruitment, así que salen sin
              Solar ni source.{' '}
            </>
          )}
          {data.excluidosPorFiltro > 0 && (
            <>
              Otros {data.excluidosPorFiltro} graduaron en el período pero no cuadran con los
              filtros activos de sede o source. Quitá los filtros para ver el total del mes.
            </>
          )}
        </p>
      )}
    </>
  )
}
