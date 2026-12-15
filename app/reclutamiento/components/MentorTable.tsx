'use client'

// Tabla de mentores.
//
// NO lleva un "% de asistencia": el mentor se asigna DESPUÉS del Solar en el 92%
// de los casos de 2026, así que ese % mediría el orden de los eventos, no al
// mentor.
//
// Columnas, en el orden del proceso:
//
//   Asignados → Asistieron → Reunión → 1ra venta → Sales Team → Graduados
//
// Asistieron es "de sus asignados, cuántos asistieron": puede ser menor que
// Asignados porque hay mentores con citados asignados de antemano que no
// llegaron.
//
// 1ra venta y Graduados (4 puntos) se cuentan SOLO desde el Solar de cada
// persona. Antes se usaba la primera venta de toda su vida y la promoción en
// Zoho: en los Solares de sep–nov 2026, 14 de 22 "con venta" eran vendedores que
// regresaban (primera venta desde 2019) y 6 de 16 "graduados" ya eran Consultor
// antes de ese Solar — todo eso se le acreditaba al mentor nuevo.
//
// "Graduados del período" NO es de la cohorte: son los que llegaron a 4
// puntos dentro del rango, vengan del Solar que vengan — los mismos del KPI de
// arriba, así que el total cuadra con él. Como cohorte daba casi 0 en un mes
// reciente (nov 2026: 1 en la tabla contra 11 en el KPI).
//
// La fila "Sin mentor" va al final y no tiene Asignados: antes sumaba ahí a
// todos los citados sin mentor, y el total de "Asignados" era en realidad el
// tamaño de la cohorte.

export interface MentorRowView {
  mentor: string
  asignados: number
  personas: number
  asistieron: number
  reunionMentor: number
  salesTeam: number
  graduados: number
  conVenta: number
}

const BORDER = '#E7ECF6'
const ROWLINE = '#EDF0F5'
const ZEBRA = '#F8FAFD'
const TOTALROW = '#EFF3FA'

function Th({ children, align = 'left', title }: { children: React.ReactNode; align?: 'left' | 'right'; title?: string }) {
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
      color: muted ? '#8A8A8F' : '#21274E', fontWeight: bold ? 700 : 500,
      borderBottom: `1px solid ${ROWLINE}`, whiteSpace: 'nowrap',
    }}>{children}</td>
  )
}

interface MentorTableProps {
  rows: MentorRowView[]
  /** Cuando la data viene del fixture no hay link a Sales Team, así que
   *  graduados y ventas no se pueden calcular. */
  outcomesDisponibles: boolean
  /** Clic en una fila: abre la vista por trainee filtrada a ese mentor. */
  onSelectMentor?: (mentor: string) => void
}

export default function MentorTable({ rows, outcomesDisponibles, onSelectMentor }: MentorTableProps) {
  if (!rows.length) return <p style={{ color: '#8A8A8F', fontSize: 13 }}>Sin mentores en este rango.</p>

  const tot = rows.reduce((a, r) => ({
    asignados: a.asignados + r.asignados,
    asistieron: a.asistieron + r.asistieron,
    reunionMentor: a.reunionMentor + r.reunionMentor,
    salesTeam: a.salesTeam + r.salesTeam,
    graduados: a.graduados + r.graduados,
    conVenta: a.conVenta + r.conVenta,
  }), { asignados: 0, asistieron: 0, reunionMentor: 0, salesTeam: 0, graduados: 0, conVenta: 0 })

  const dash = (n: number) => (outcomesDisponibles ? n.toLocaleString('en-US') : '—')

  return (
    <>
    <div style={{ overflowX: 'auto', border: `1px solid ${BORDER}`, borderRadius: 16 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
        <thead>
          <tr>
            <Th>Mentor</Th>
            <Th align="right" title="Reclutas de este Solar que tienen a este mentor asignado">Asignados</Th>
            <Th align="right" title="De esos, cuántos asistieron al Solar">Asistieron</Th>
            <Th align="right" title="Tienen fecha de «Reunión con mentor» en Zoho">Reunión</Th>
            <Th align="right" title="Hicieron al menos una venta DESPUÉS de su Solar">Con 1ra venta</Th>
            <Th align="right" title="Creados en Sales Team, típicamente a raíz de la primera venta">Sales Team</Th>
            <Th align="right" title="Llegaron a 4 puntos de venta (contados desde su Solar) dentro del rango de fechas, vengan del Solar que vengan. Es el mismo conteo que el KPI «Graduados · 4 puntos».">Graduados del período</Th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr
              key={r.mentor}
              onClick={onSelectMentor ? () => onSelectMentor(r.mentor) : undefined}
              title={onSelectMentor ? `Ver los trainees de ${r.mentor}` : undefined}
              style={{ background: i % 2 ? ZEBRA : '#fff', cursor: onSelectMentor ? 'pointer' : undefined }}
            >
              <Td bold muted={r.mentor === 'Sin mentor'}>{r.mentor}</Td>
              <Td align="right" muted={!r.asignados}>{r.asignados ? r.asignados.toLocaleString('en-US') : '—'}</Td>
              <Td align="right">{r.asistieron.toLocaleString('en-US')}</Td>
              <Td align="right" muted={!r.reunionMentor}>{r.reunionMentor ? r.reunionMentor.toLocaleString('en-US') : '—'}</Td>
              <Td align="right">{dash(r.conVenta)}</Td>
              <Td align="right" muted={!r.salesTeam}>{r.salesTeam ? r.salesTeam.toLocaleString('en-US') : '—'}</Td>
              <Td align="right">{dash(r.graduados)}</Td>
            </tr>
          ))}
          <tr style={{ background: TOTALROW }}>
            <Td bold>Total</Td>
            <Td align="right" bold>{tot.asignados.toLocaleString('en-US')}</Td>
            <Td align="right" bold>{tot.asistieron.toLocaleString('en-US')}</Td>
            <Td align="right" bold>{tot.reunionMentor ? tot.reunionMentor.toLocaleString('en-US') : '—'}</Td>
            <Td align="right" bold>{dash(tot.conVenta)}</Td>
            <Td align="right" bold>{tot.salesTeam ? tot.salesTeam.toLocaleString('en-US') : '—'}</Td>
            <Td align="right" bold>{dash(tot.graduados)}</Td>
          </tr>
        </tbody>
      </table>
    </div>

    <p style={{ fontSize: 10.5, color: '#8A8A8F', marginTop: 12, lineHeight: 1.5, fontFamily: "'Montserrat', sans-serif" }}>
      Las columnas siguen el orden del proceso: se asigna mentor, asisten al Solar, reunión,
      primera venta, creación en Sales Team y graduación (4 puntos). <strong>Graduados del
      período</strong> cuenta a quienes llegaron a 4 puntos dentro del rango de fechas, sin
      importar de qué Solar vienen —el mismo número del KPI de arriba—, así que un mentor puede
      tener graduados aunque no tenga asignados en estos Solares. Las ventas se cuentan
      solo desde el Solar de cada persona, así que un vendedor que regresa no le suma al
      mentor nuevo lo que vendió antes; y quien ya tenía 4+ puntos antes de su Solar (un
      veterano que regresa) no cuenta ni como 1ra venta ni como graduado. La fila <strong>Sin mentor</strong> son los citados sin
      mentor asignado; «Asistieron» ahí son los que llegaron al Solar y todavía no tienen mentor.
    </p>
    </>
  )
}
