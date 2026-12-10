// Read-only: ¿dónde vive Channel Info en el lado de deals y qué cobertura tiene?
//   npx tsx --env-file=.env.local scripts/diag-comisiones-channel.mts [YYYY-MM]
import { getRedshiftPool } from '../lib/redshift.ts'
const pool = getRedshiftPool()
const mes = process.argv[2] ?? '2026-11'
const from = `${mes}-01`
const cols = await pool.query(`
  SELECT table_schema, table_name, column_name FROM information_schema.columns
  WHERE column_name ILIKE '%channel%' AND table_schema IN ('dwh','dw_zoho')
  ORDER BY 1,2,3`)
console.log('Columnas *channel*:'); console.table(cols.rows)
const fdCols = await pool.query(`SELECT column_name FROM information_schema.columns
  WHERE table_schema='dwh' AND table_name='fact_deals' ORDER BY ordinal_position`)
console.log('fact_deals:', fdCols.rows.map(r => r.column_name).join(', '))
const cov = await pool.query(`
  WITH d AS (
    SELECT DISTINCT fd.zoho_deal_id, fd.associated_lead
    FROM dwh.fact_deals fd
    JOIN dwh.dim_status_reason dsr ON dsr.id_status_reason = fd.id_status_reason AND dsr.is_current = true
    WHERE fd.closing_date >= $1::date AND fd.closing_date < ($1::date + interval '1 month')
      AND dsr.on_hold_status IS NULL AND COALESCE(dsr.stage,'') <> 'Cancelled'
  ),
  ci AS (
    SELECT zoho_channel_id, tipo_de_evento FROM (
      SELECT zoho_channel_id, tipo_de_evento,
        ROW_NUMBER() OVER (PARTITION BY zoho_channel_id ORDER BY fecha_inicio DESC NULLS LAST) rn
      FROM dwh.dim_channel_info) t WHERE rn = 1
  ),
  l AS (
    SELECT fl.zoho_lead_id, MAX(dls.channel_info) AS channel_info
    FROM dwh.fact_leads fl JOIN dwh.dim_lead_source dls ON dls.id_lead_source = fl.id_lead_source
    WHERE fl.zoho_lead_id IN (SELECT associated_lead FROM d)
    GROUP BY 1
  )
  SELECT COALESCE(ci.tipo_de_evento, CASE WHEN d.associated_lead IS NULL THEN '(sin lead)'
           WHEN l.zoho_lead_id IS NULL THEN '(lead no en fact_leads)'
           WHEN l.channel_info IS NULL THEN '(lead sin channel_info)' ELSE '(CI no en dim)' END) AS tipo,
         COUNT(*) AS deals
  FROM d LEFT JOIN l ON l.zoho_lead_id = d.associated_lead
  LEFT JOIN ci ON ci.zoho_channel_id = l.channel_info
  GROUP BY 1 ORDER BY 2 DESC`, [from])
console.log(`Deals activos ${mes} por tipo_de_evento:`); console.table(cov.rows)
await pool.end()
