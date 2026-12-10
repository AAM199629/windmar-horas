// ── Reportes de comisiones ─────────────────────────────────────────────────
//
// Tres reportes mensuales para pagar comisiones, todos por fecha de cierre:
//
//  1. Asalariados — ventas PROPIAS de cada asalariado cuyo cierre cae dentro de
//     su periodo en el programa. Quien entró a mitad de mes no arrastra ventas
//     de antes; quien salió a mitad de mes sí conserva las que hizo adentro.
//  2. Canales full commission — ventas de Booth Malls, Home Depot, Cambaceo y
//     Booth Independiente hechas por alguien que en ESA fecha no era asalariado.
//     Con (1) forman una partición: ninguna venta cae en los dos.
//  3. Graduados — 4ta venta desde el Solar con fecha en el mes (reclutamiento).
//
// Venta = deal activo (sin on_hold_status y stage <> 'Cancelled'), de cualquier
// producto excepto el pipeline 'Service' (son servicios, no ventas).

import { getRedshiftPool } from './redshift'
import { lugarCanonico } from './canales'
import { getGraduadosEnRango, type GraduadoRow, type VeteranoRow } from './reclutamiento'

// ── Mes ────────────────────────────────────────────────────────────────────

export interface MesRango {
  mes: string     // YYYY-MM
  from: string    // YYYY-MM-01
  to: string      // último día del mes, inclusivo
  label: string   // 'Noviembre 2026'
}

const MESES = [
  'Enero','Febrero','Marzo','Abril','Mayo','Junio',
  'Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre',
]

const pad = (n: number) => String(n).padStart(2, '0')

/** El mes que se paga por defecto: el anterior al actual. */
export function mesAnterior(today = new Date()): string {
  const y = today.getFullYear()
  const m = today.getMonth() // 0-based → ya es el mes anterior en 1-based
  return m === 0 ? `${y - 1}-12` : `${y}-${pad(m)}`
}

export function parseMes(mes: string | null | undefined): MesRango | null {
  const m = /^(\d{4})-(\d{2})$/.exec(mes ?? '')
  if (!m) return null
  const y = Number(m[1]), mo = Number(m[2])
  if (mo < 1 || mo > 12) return null
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return {
    mes: `${y}-${pad(mo)}`,
    from: `${y}-${pad(mo)}-01`,
    to: `${y}-${pad(mo)}-${pad(last)}`,
    label: `${MESES[mo - 1]} ${y}`,
  }
}

// ── Periodos de asalariado ────────────────────────────────────────────────

export interface PeriodoAsalariado {
  email: string
  nombre: string
  rolActual: string | null
  inicio: string          // YYYY-MM-DD
  fin: string | null      // YYYY-MM-DD inclusivo; null = sigue en el programa
}

const EMPLEADO_PREFIX = 'Empleado - '

/**
 * Todos los que tienen fecha de entrada al programa, SIN filtrar por rol: quien
 * sale del programa pasa a 'Consultor'/'Lider' en Zoho y filtrar por rol actual
 * perdería las ventas que hizo como asalariado en su último mes.
 *
 * Fin del periodo: `consultor_asalariado_end_date`, con `fecha_terminacion_asalariado`
 * de respaldo. Una fecha de fin anterior al inicio es de un periodo previo
 * (re-entrada al programa) y se ignora.
 *
 * Si no hay fin válido y el rol actual ya no es de Empleado, no se puede saber
 * cuándo salió: el periodo se descarta (y queda en `sinFin` para revisión).
 */
export async function getPeriodosAsalariado(): Promise<{
  periodos: Map<string, PeriodoAsalariado>
  sinFin: PeriodoAsalariado[]
}> {
  const pool = getRedshiftPool()
  const { rows } = await pool.query(`
    SELECT LOWER(email) AS email,
           full_name,
           sales_role,
           TO_CHAR(empleado_consultor_start_date, 'YYYY-MM-DD') AS inicio,
           TO_CHAR(consultor_asalariado_end_date, 'YYYY-MM-DD') AS fin_programa,
           TO_CHAR(fecha_terminacion_asalariado,  'YYYY-MM-DD') AS terminacion
    FROM dw_zoho.dim_sales_team_member
    WHERE empleado_consultor_start_date IS NOT NULL
      AND email IS NOT NULL
  `)

  const periodos = new Map<string, PeriodoAsalariado>()
  const sinFin: PeriodoAsalariado[] = []
  for (const r of rows as Record<string, string | null>[]) {
    const inicio = r.inicio!
    const valido = (d: string | null) => (d && d >= inicio ? d : null)
    const fin = valido(r.fin_programa) ?? valido(r.terminacion)
    const rol = r.sales_role ?? null
    const p: PeriodoAsalariado = {
      email: r.email!,
      nombre: r.full_name ?? r.email!,
      rolActual: rol,
      inicio,
      fin,
    }
    if (!fin && !(rol ?? '').startsWith(EMPLEADO_PREFIX)) { sinFin.push(p); continue }
    periodos.set(p.email, p)
  }
  return { periodos, sinFin }
}

export function enPeriodo(p: PeriodoAsalariado | undefined, fecha: string): boolean {
  if (!p) return false
  return fecha >= p.inicio && (p.fin === null || fecha <= p.fin)
}

// ── Deals del mes ─────────────────────────────────────────────────────────

export type CanalComision = 'mall' | 'home-depot' | 'cambaceo' | 'independiente'
export type FuenteCanal = 'Channel Info' | 'Booth' | 'Lead Source'

export const CANAL_COMISION_LABEL: Record<CanalComision, string> = {
  'mall':          'Booth Malls',
  'home-depot':    'Home Depot',
  'cambaceo':      'Cambaceo',
  'independiente': 'Booth Independiente',
}

export const CANAL_COMISION_ORDER: CanalComision[] = ['mall', 'home-depot', 'cambaceo', 'independiente']

/** dim_channel_info.tipo_de_evento → canal de comisión. */
const CANAL_POR_TIPO: Record<string, CanalComision> = {
  'Centro Comercial':     'mall',
  'Home Depot':           'home-depot',
  'Vans':                 'cambaceo',
  'Supermercados':        'independiente',
  'Ferreterias':          'independiente',
  'Eventos Especiales':   'independiente',
  'Estacion de Gasolina': 'independiente',
}

export interface DealComision {
  dealId: string
  dealName: string | null
  closingDate: string
  email: string
  vendedor: string
  rolActual: string | null
  pipeline: string | null
  stage: string | null
  monto: number | null
  kw: number | null
  baterias: number | null
  linkCrm: string | null
  leadSource: string | null
  booth: string | null
  ciNombre: string | null
  ciPueblo: string | null
  ciTipo: string | null
  canal: CanalComision | null
  lugar: string | null
  fuenteCanal: FuenteCanal | null
}

/**
 * Canal de la venta. Channel Info manda. Solo si el deal no tiene Channel Info
 * (sin lead asociado, o un CI vacío) se cae al booth y luego al lead source.
 * Un CI con nombre pero sin tipo ('Outbound', 'Radio', 'Telemundo') es un canal
 * no físico: no se le busca respaldo.
 */
export function clasificarCanal(d: Pick<DealComision, 'ciNombre' | 'ciPueblo' | 'ciTipo' | 'booth' | 'leadSource'>):
  { canal: CanalComision; lugar: string; fuente: FuenteCanal } | null {
  if (d.ciTipo) {
    const canal = CANAL_POR_TIPO[d.ciTipo]
    if (!canal) return null
    return { canal, lugar: lugarCanonico(d.ciNombre, d.ciPueblo, d.ciTipo), fuente: 'Channel Info' }
  }
  const ciNombre = (d.ciNombre ?? '').trim()
  if (ciNombre && ciNombre.toLowerCase() !== 'null') return null

  const booth = (d.booth ?? '').trim()
  if (/^home depot\b/i.test(booth)) return { canal: 'home-depot', lugar: booth, fuente: 'Booth' }
  if (/^malls?\b/i.test(booth))     return { canal: 'mall',       lugar: booth, fuente: 'Booth' }

  const ls = (d.leadSource ?? '').trim()
  const l = ls.toLowerCase()
  if (l.includes('home depot'))                       return { canal: 'home-depot',    lugar: ls, fuente: 'Lead Source' }
  if (l.includes('mall'))                             return { canal: 'mall',          lugar: ls, fuente: 'Lead Source' }
  if (l.includes('booth peq'))                        return { canal: 'independiente', lugar: ls, fuente: 'Lead Source' }
  if (l.includes('canvass') || l.includes('cambaceo')) return { canal: 'cambaceo',     lugar: ls, fuente: 'Lead Source' }
  return null
}

/** Deals activos con cierre en [from, to], uno por zoho_deal_id, con su Channel Info. */
export async function getDealsComision(from: string, to: string): Promise<DealComision[]> {
  const pool = getRedshiftPool()
  const { rows } = await pool.query(`
    WITH d AS (
      SELECT fd.zoho_deal_id,
             ROW_NUMBER() OVER (PARTITION BY fd.zoho_deal_id ORDER BY fd.id_fact_deal DESC) AS rn,
             LOWER(ds.sale_rep_email)               AS email,
             TO_CHAR(fd.closing_date, 'YYYY-MM-DD') AS closing_date,
             dp.pipeline,
             dp.case_number,
             dsr.stage,
             fd.amount,
             fd.system_size_kw1,
             fd.battery_qty,
             fd.link_crm,
             fd.associated_lead,
             dms.lead_source,
             dod.booth
      FROM dwh.fact_deals fd
      JOIN dwh.dim_staff ds
        ON ds.id_staff = fd.id_staff AND ds.is_current = true
      JOIN dwh.dim_status_reason dsr
        ON dsr.id_status_reason = fd.id_status_reason AND dsr.is_current = true
      LEFT JOIN dwh.dim_profiles dp
        ON dp.id_profile = fd.id_profile
      LEFT JOIN dwh.dim_marketing_source dms
        ON dms.id_marketing_source = fd.id_marketing_source
      LEFT JOIN dwh.dim_operations_details dod
        ON dod.id_operations_details = fd.id_operations_details
      WHERE fd.closing_date >= $1::date
        AND fd.closing_date <  ($2::date + 1)
        AND dsr.on_hold_status IS NULL
        AND COALESCE(dsr.stage, '') <> 'Cancelled'
        AND COALESCE(dp.pipeline, '') <> 'Service'
        AND ds.sale_rep_email IS NOT NULL
    ),
    lead_ci AS (
      SELECT fl.zoho_lead_id, MAX(dls.channel_info) AS channel_info
      FROM dwh.fact_leads fl
      JOIN dwh.dim_lead_source dls ON dls.id_lead_source = fl.id_lead_source
      WHERE fl.zoho_lead_id IN (SELECT associated_lead FROM d WHERE rn = 1 AND associated_lead IS NOT NULL)
      GROUP BY 1
    ),
    ci AS (
      SELECT zoho_channel_id, nombre_channel_info, pueblo, tipo_de_evento
      FROM (
        SELECT zoho_channel_id, nombre_channel_info, pueblo, tipo_de_evento,
               ROW_NUMBER() OVER (PARTITION BY zoho_channel_id ORDER BY fecha_inicio DESC NULLS LAST) AS rn
        FROM dwh.dim_channel_info
      ) t WHERE t.rn = 1
    ),
    stm AS (
      -- Hay emails con más de un registro: se prefiere el vigente.
      SELECT em, full_name, sales_role FROM (
        SELECT LOWER(email) AS em, full_name, sales_role,
               ROW_NUMBER() OVER (PARTITION BY LOWER(email) ORDER BY (inactive = 'False') DESC, member_id) AS rn
        FROM dw_zoho.dim_sales_team_member
        WHERE email IS NOT NULL
      ) t WHERE t.rn = 1
    )
    SELECT d.zoho_deal_id, d.case_number, d.closing_date, d.email,
           COALESCE(stm.full_name, d.email) AS vendedor, stm.sales_role,
           d.pipeline, d.stage, d.amount, d.system_size_kw1, d.battery_qty, d.link_crm,
           d.lead_source, d.booth,
           ci.nombre_channel_info, ci.pueblo, ci.tipo_de_evento
    FROM d
    LEFT JOIN lead_ci ON lead_ci.zoho_lead_id = d.associated_lead
    LEFT JOIN ci      ON ci.zoho_channel_id   = lead_ci.channel_info
    LEFT JOIN stm     ON stm.em               = d.email
    WHERE d.rn = 1
    ORDER BY d.closing_date, d.zoho_deal_id
  `, [from, to])

  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))
  return (rows as Record<string, unknown>[]).map(r => {
    const base = {
      dealId:      String(r.zoho_deal_id),
      dealName:    (r.case_number as string) || null,
      closingDate: r.closing_date as string,
      email:       r.email as string,
      vendedor:    (r.vendedor as string) || (r.email as string),
      rolActual:   (r.sales_role as string) || null,
      pipeline:    (r.pipeline as string) || null,
      stage:       (r.stage as string) || null,
      monto:       num(r.amount),
      // system_size_kw1 viene en watts pese al nombre (3280 = 3.28 kW).
      kw:          num(r.system_size_kw1) !== null ? Number(r.system_size_kw1) / 1000 : null,
      baterias:    num(r.battery_qty),
      linkCrm:     (r.link_crm as string) || null,
      leadSource:  (r.lead_source as string) || null,
      booth:       (r.booth as string) || null,
      ciNombre:    (r.nombre_channel_info as string) ?? null,
      ciPueblo:    (r.pueblo as string) ?? null,
      ciTipo:      (r.tipo_de_evento as string) ?? null,
    }
    const c = clasificarCanal(base)
    return { ...base, canal: c?.canal ?? null, lugar: c?.lugar ?? null, fuenteCanal: c?.fuente ?? null }
  })
}

// ── Reportes ──────────────────────────────────────────────────────────────

export interface VentaAsalariado extends DealComision {
  periodo: PeriodoAsalariado
}

export interface AsalariadoResumen {
  periodo: PeriodoAsalariado
  ventas: VentaAsalariado[]
}

export interface ReporteAsalariados {
  porVendedor: AsalariadoResumen[]
  total: number
  /** Ventas del mes de asalariados que cayeron fuera de su periodo (antes de entrar / después de salir). */
  fueraDePeriodo: VentaAsalariado[]
  /** Personas con fecha de entrada pero sin fecha de salida y que ya no son Empleado. */
  sinFin: PeriodoAsalariado[]
}

export function buildReporteAsalariados(
  deals: DealComision[],
  periodos: Map<string, PeriodoAsalariado>,
  sinFin: PeriodoAsalariado[],
): ReporteAsalariados {
  const por = new Map<string, AsalariadoResumen>()
  const fueraDePeriodo: VentaAsalariado[] = []
  for (const d of deals) {
    const p = periodos.get(d.email)
    if (!p) continue
    const v = { ...d, periodo: p }
    if (!enPeriodo(p, d.closingDate)) { fueraDePeriodo.push(v); continue }
    const r = por.get(p.email) ?? { periodo: p, ventas: [] }
    r.ventas.push(v)
    por.set(p.email, r)
  }
  const porVendedor = [...por.values()].sort((a, b) => a.periodo.nombre.localeCompare(b.periodo.nombre, 'es'))
  return {
    porVendedor,
    total: porVendedor.reduce((s, r) => s + r.ventas.length, 0),
    fueraDePeriodo,
    sinFin: sinFin.filter(p => deals.some(d => d.email === p.email)),
  }
}

export interface ReporteCanales {
  porCanal: { canal: CanalComision; ventas: DealComision[] }[]
  total: number
}

export function buildReporteCanales(
  deals: DealComision[],
  periodos: Map<string, PeriodoAsalariado>,
): ReporteCanales {
  const porCanal = CANAL_COMISION_ORDER.map(canal => ({
    canal,
    ventas: deals
      .filter(d => d.canal === canal && !enPeriodo(periodos.get(d.email), d.closingDate))
      .sort((a, b) =>
        (a.lugar ?? '').localeCompare(b.lugar ?? '', 'es') ||
        a.vendedor.localeCompare(b.vendedor, 'es') ||
        a.closingDate.localeCompare(b.closingDate)),
  }))
  return { porCanal, total: porCanal.reduce((s, c) => s + c.ventas.length, 0) }
}

export interface GraduadoComision extends GraduadoRow {
  veterano: boolean
  ventasPrevias: number
}

export interface ReporteGraduados {
  cuentan: GraduadoComision[]
  /** Veteranos sin una promoción a Consultor posterior a su Solar. */
  noCuentan: GraduadoComision[]
}

/**
 * Un veterano (4+ ventas antes del Solar) que volvió como trainee cuenta como
 * graduado solo si Zoho lo re-promovió: Consultor Start Date posterior al Solar.
 */
export function buildReporteGraduados(rows: GraduadoRow[], veteranos: VeteranoRow[]): ReporteGraduados {
  const cuentan: GraduadoComision[] = rows.map(r => ({ ...r, veterano: false, ventasPrevias: 0 }))
  const noCuentan: GraduadoComision[] = []
  for (const v of veteranos) {
    const g = { ...v, veterano: true }
    if (v.promocionZoho && v.promocionZoho >= v.solar) cuentan.push(g)
    else noCuentan.push(g)
  }
  const orden = (a: GraduadoComision, b: GraduadoComision) =>
    a.graduacion.localeCompare(b.graduacion) || a.nombre.localeCompare(b.nombre, 'es')
  return { cuentan: cuentan.sort(orden), noCuentan: noCuentan.sort(orden) }
}

// ── Carga ─────────────────────────────────────────────────────────────────

export type ReporteKey = 'asalariados' | 'canales' | 'graduados' | 'todo'

export interface ComisionesData {
  rango: MesRango
  asalariados?: ReporteAsalariados
  canales?: ReporteCanales
  graduados?: ReporteGraduados
}

/** Carga solo lo que el reporte pide. */
export async function loadComisiones(rango: MesRango, reporte: ReporteKey): Promise<ComisionesData> {
  const quiereVentas = reporte !== 'graduados'
  const quiereGrad = reporte === 'graduados' || reporte === 'todo'

  const [deals, per, grad] = await Promise.all([
    quiereVentas ? getDealsComision(rango.from, rango.to) : Promise.resolve(null),
    quiereVentas ? getPeriodosAsalariado() : Promise.resolve(null),
    quiereGrad ? getGraduadosEnRango({ solarFrom: rango.from, solarTo: rango.to }) : Promise.resolve(null),
  ])

  const out: ComisionesData = { rango }
  if (deals && per) {
    if (reporte === 'asalariados' || reporte === 'todo') out.asalariados = buildReporteAsalariados(deals, per.periodos, per.sinFin)
    if (reporte === 'canales' || reporte === 'todo')     out.canales     = buildReporteCanales(deals, per.periodos)
  }
  if (grad) out.graduados = buildReporteGraduados(grad.rows, grad.veteranoRows)
  return out
}
