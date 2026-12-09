// ¿La promoción a Consultor coincide con la 4ta venta? ¿Cuántos llegan a la 4ta por mes?
// npx tsx --env-file=.env.local scripts/diag-cuarta-venta.mts
import { getRedshiftPool } from '../lib/redshift.ts'
const pool = getRedshiftPool()
const h = (s: string) => console.log(`\n${'─'.repeat(70)}\n${s}\n${'─'.repeat(70)}`)

const VENTAS = `
  ventas AS (
    SELECT LOWER(ds.sale_rep_email) AS em, fd.zoho_deal_id, MIN(fd.closing_date) AS d
    FROM dwh.fact_deals fd
    JOIN dwh.dim_staff ds ON ds.id_staff = fd.id_staff AND ds.is_current = true
    JOIN dwh.dim_status_reason dsr ON dsr.id_status_reason = fd.id_status_reason AND dsr.is_current = true
    WHERE dsr.on_hold_status IS NULL AND COALESCE(dsr.stage,'') <> 'Cancelled'
      AND ds.sale_rep_email IS NOT NULL AND fd.closing_date IS NOT NULL
    GROUP BY 1, 2
  )`

h('Graduados 2026 (consultor_start_date): ¿en qué venta # estaban al graduar?')
const a = await pool.query(`
  WITH ${VENTAS},
  g AS (SELECT member_id, LOWER(email) em, LEFT(consultor_start_date,10) grad
        FROM dw_zoho.dim_sales_team_member
        WHERE LEFT(consultor_start_date,10) >= '2026-01-01'),
  r AS (SELECT g.member_id, g.grad, v.d, ROW_NUMBER() OVER (PARTITION BY g.member_id ORDER BY v.d, v.zoho_deal_id) rn
        FROM g JOIN ventas v ON v.em = g.em)
  SELECT g.member_id, g.grad,
         (SELECT COUNT(*) FROM r WHERE r.member_id = g.member_id AND r.d <= g.grad::date) AS ventas_al_graduar,
         MAX(CASE WHEN r.rn = 4 THEN r.d END) AS cuarta
  FROM g LEFT JOIN r ON r.member_id = g.member_id
  GROUP BY 1, 2`).catch(e => ({ rows: [], err: e.message }))
if ('err' in a) console.log(a.err)
const dist = new Map<string, number>(); const lags: number[] = []
for (const r of a.rows) {
  const n = Number(r.ventas_al_graduar); const b = n >= 6 ? '6+' : String(n)
  dist.set(b, (dist.get(b) ?? 0) + 1)
  if (r.cuarta) lags.push(Math.round((Date.parse(r.grad) - +new Date(r.cuarta)) / 864e5))
}
console.log('n graduados:', a.rows.length); console.log('ventas al graduar →', Object.fromEntries([...dist].sort()))
lags.sort((x, y) => x - y)
console.log('días 4ta venta → graduación: p10/p50/p90', lags[Math.floor(lags.length*.1)], lags[Math.floor(lags.length*.5)], lags[Math.floor(lags.length*.9)])

h('Reclutas (con record + Solar) que alcanzaron la 4ta venta, por mes (ventas contadas desde su Solar)')
const b = await pool.query(`
  WITH ${VENTAS},
  rec AS (
    SELECT st.sales_team_matching_id AS mid,
           MAX(COALESCE(t.asistio_oportunidad, t.asistio_training1_basicos, t.asistio_training2_generando, t.asistio_crea_y_max, t.reunion_con_mentor)) AS solar
    FROM sales_recruitment.fact_sales_recruitment f
    JOIN sales_recruitment.dim_recruit_timeline t ON t.id_recruit_timeline = f.id_recruit_timeline
    JOIN sales_recruitment.dim_recruit_staff st ON st.id_recruit_staff = f.id_recruit_staff
    WHERE st.sales_team_matching_id IS NOT NULL
    GROUP BY 1),
  r AS (
    SELECT rec.mid, v.d, ROW_NUMBER() OVER (PARTITION BY rec.mid ORDER BY v.d, v.zoho_deal_id) rn
    FROM rec
    JOIN dw_zoho.dim_sales_team_member m ON m.member_id = rec.mid
    JOIN ventas v ON v.em = LOWER(m.email)
    WHERE rec.solar IS NOT NULL AND v.d >= rec.solar)
  SELECT TO_CHAR(d, 'YYYY-MM') mes, COUNT(*) n FROM r WHERE rn = 4 AND d >= '2025-06-01' GROUP BY 1 ORDER BY 1`)
console.table(b.rows)
await pool.end()
