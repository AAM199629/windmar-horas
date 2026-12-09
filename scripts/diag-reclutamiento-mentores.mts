// Verifica la tabla de mentores, los KPIs de cohorte y "Graduados · 4ta venta".
// npx tsx --env-file=.env.local scripts/diag-reclutamiento-mentores.mts [solarFrom] [solarTo]
import { getRedshiftPool } from '../lib/redshift.ts'
import {
  loadRecruitRows, buildCohorts, cohortUniverse, buildKpis, buildMentorRoster,
  getMemberOutcomes, getGraduadosEnRango, outcomeDesdeSolar,
} from '../lib/reclutamiento.ts'

const pool = getRedshiftPool()
const h = (s: string) => console.log(`\n${'─'.repeat(70)}\n${s}\n${'─'.repeat(70)}`)
const [from = '2026-09-01', to = '2026-11-30'] = process.argv.slice(2)
const f = { solarFrom: from, solarTo: to }

const { rows } = await loadRecruitRows(f)
const c = buildCohorts(rows, f)
const uni = cohortUniverse(c)
const ids = [...new Set(uni.map(r => r.salesTeamMatchingId).filter(Boolean))] as string[]
const out = await getMemberOutcomes(ids)
const k = buildKpis(c, out)
const g0 = await getGraduadosEnRango(f)
const m = buildMentorRoster(c, out, g0.rows)

h(`Cohorte de Solares ${from} → ${to}`)
console.log("KPIs:", { asistieron: k.asistieron, veteranos: k.veteranos, graduados: k.graduados, conVenta: k.conVenta, medianaDias1raVenta: k.diasMedianosPrimeraVenta })
const tot = m.reduce((a, r) => ({ asig: a.asig + r.asignados, asis: a.asis + r.asistieron, reu: a.reu + r.reunionMentor, st: a.st + r.salesTeam, gr: a.gr + r.graduados, v: a.v + r.conVenta }), { asig: 0, asis: 0, reu: 0, st: 0, gr: 0, v: 0 })
console.log('Totales tabla mentores:', tot)
console.table(m.filter(r => r.conVenta || r.graduados || r.mentor === 'Sin mentor'))

h('Chequeo: ninguna venta contada es anterior al Solar')
let malas = 0
for (const r of uni) { const o = outcomeDesdeSolar(r, out); if (o.primeraVenta && o.base && o.primeraVenta < o.base) malas++ }
console.log({ ventasAntesDelSolar: malas })

h('Graduados · 4ta venta en el rango')
const g = await getGraduadosEnRango(f)
console.log({ n: g.rows.length, mediana: g.diasMedianos, excluidos: g.excluidosPorFiltro, veteranos: g.veteranos })
console.log('Primer graduado, ventas:', g.rows[0]?.ventas)
console.table(g.rows.map(r => ({ nombre: r.nombre, solar: r.solar, cuarta: r.graduacion, dias: r.diasDesdeSolar, zoho: r.promocionZoho, rol: r.rol, mentor: r.mentor })))

h('¿Se llena "Reunión con mentor"? (por mes de Solar, 2026)')
const reu = await pool.query(`
  SELECT TO_CHAR(COALESCE(t.asistio_oportunidad, t.asistio_training1_basicos, t.asistio_training2_generando, t.asistio_crea_y_max), 'YYYY-MM') mes,
         COUNT(*) asistieron, COUNT(t.reunion_con_mentor) con_reunion
  FROM sales_recruitment.dim_recruit_timeline t
  WHERE COALESCE(t.asistio_oportunidad, t.asistio_training1_basicos, t.asistio_training2_generando, t.asistio_crea_y_max) >= '2026-01-01'
  GROUP BY 1 ORDER BY 1`)
console.table(reu.rows)
await pool.end()
