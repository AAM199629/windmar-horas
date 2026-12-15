import { readFileSync } from 'fs'
import path from 'path'
import { getRedshiftPool } from './redshift'
import { parseSolarAcademySede, sortSedes, formLabel, type SolarAcademyHorario } from './constants'

// ─────────────────────────────────────────────────────────────────────────────
// Reclutamiento / Solar Academy
//
// Fuente de producción: dw_zoho.dim_sales_recruitment (ver
// scripts/ETL-REQUEST-sales-recruitment.md). Mientras el ETL no aterrice se lee
// un fixture CSV exportado del módulo (data/recruitment-seed.csv, gitignored)
// para poder desarrollar y validar contra data real.
//
// Las dos rutas producen el mismo RecruitRow, así que todo lo de abajo —
// filtros, funnel, agregaciones — corre igual con cualquiera de las dos.
// ─────────────────────────────────────────────────────────────────────────────

export const RECRUIT_SCHEMA = 'sales_recruitment'
const SEED_PATH = path.join(process.cwd(), 'data', 'recruitment-seed.csv')

/** Las 7 etapas del grupo "Solar Academy - Fechas y Detalles", en orden. */
export const STAGE_KEYS = [
  'llamado',
  'citado',
  'asistioOportunidad',
  'asistioTrainingI',
  'asistioTrainingII',
  'asistioCreaYMax',
  'reunionMentor',
] as const
export type StageKey = (typeof STAGE_KEYS)[number]

/** Encabezados del export de Zoho, en el mismo orden que STAGE_KEYS. */
const STAGE_CSV_HEADERS: Record<StageKey, string> = {
  llamado:            '(1) Llamado',
  citado:             '(2) Citado',
  asistioOportunidad: '(3) Asistio - Oportunidad',
  asistioTrainingI:   '(4) Asistio - Training I Basicos',
  asistioTrainingII:  '(5) Asistio - Training II Generando',
  asistioCreaYMax:    '(6) Asistio - Crea y Max',
  reunionMentor:      '(7) Reunión con Mentor',
}

export interface RecruitRow {
  recruitmentId: string
  name: string
  source: string
  sede: string
  horario: SolarAcademyHorario
  mentor: string | null
  /** Etiqueta legible del formulario de registro (dim_recruit_source.form_id).
   *  Segundo eje de atribución junto a `source`, no es una sede. */
  formulario: string
  salesTeamCreatedDate: string | null
  salesTeamMatchingId: string | null
  /** ISO date (YYYY-MM-DD) o null, por etapa. */
  stages: Record<StageKey, string | null>
}

export const SOURCE_VACIO = 'Sin source'
export const MENTOR_SIN_ASIGNAR = 'Sin mentor'

// ─── Etapas visibles del funnel ──────────────────────────────────────────────
// Las cuatro sesiones (3)–(6) se sellan el mismo día en 173 de 174 records del
// export: el Solar Academy es un evento de un día que cubre los 4 módulos.
// Mostrarlas como 4 barras daría 4 barras idénticas, así que se colapsan en una
// sola etapa cuyo "alcanzado" es la primera de las cuatro.

export interface FunnelStage {
  key: string
  label: string
  /** Etapas subyacentes; se alcanza si cualquiera de ellas tiene fecha. */
  members: StageKey[]
}

export const FUNNEL_STAGES: FunnelStage[] = [
  { key: 'llamado',  label: 'Llamados',          members: ['llamado'] },
  { key: 'citado',   label: 'Citados al Solar',  members: ['citado'] },
  { key: 'asistio',  label: 'Asistió al Solar',  members: ['asistioOportunidad', 'asistioTrainingI', 'asistioTrainingII', 'asistioCreaYMax'] },
  { key: 'reunion',  label: 'Reunión con Mentor', members: ['reunionMentor'] },
]

// ─── Filtros: el modelo anclado ──────────────────────────────────────────────
//
// El Solar Academy es un evento semanal (14 fechas distintas entre jun y ago
// 2026, cadencia de miércoles). Tener tres ejes de fecha independientes hacía
// que la misma fecha diera números muy distintos según en qué campo la pusieras.
//
// Ahora hay UN ancla: la fecha del Solar. Todo lo demás se deriva de ella:
//
//   Llamados   → sa_1_llamado ∈ [solarFrom − lookback, solarTo]
//   Citados    → sa_2_citado  ∈ [solarFrom, solarTo]      (citados PARA ese Solar)
//   Asistieron → primera fecha de asistencia ∈ [solarFrom, solarTo]
//   Reunión    → de los que asistieron, los que tienen (7)
//
// Cada etapa tiene su propia población: NO es una cadena de subconjuntos. En el
// export de jun–ago 2026 solo el 65% de los citados para un día fue llamado
// dentro de los 7 días previos (85% con 14 días, 95% con 30). Por eso el
// primer porcentaje es el rendimiento de esa ventana de llamadas, no una
// conversión, y `citadosDesdeVentana` expone el solapamiento real.

export const DEFAULT_LOOKBACK_DAYS = 7
export const LOOKBACK_OPTIONS = [7, 14, 21, 30] as const

export interface RecruitFilters {
  sede?: string
  horario?: SolarAcademyHorario
  source?: string
  /** Etiqueta de formulario, ya normalizada por formLabel(). */
  formulario?: string
  /** Ancla: rango de fechas del Solar Academy. */
  solarFrom?: string
  solarTo?: string
  /** Días hacia atrás desde solarFrom para contar llamadas. */
  lookbackDays?: number
}

export type SolarAcademyHorarioFilter = SolarAcademyHorario | undefined

function shiftDays(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Sin límites igual exige que la fecha exista: "citados" sin ancla son los que
 *  tienen fecha de cita, no todo el universo. */
function inRange(date: string | null, from?: string, to?: string): boolean {
  if (!date) return false
  if (from && date < from) return false
  if (to && date > to) return false
  return true
}

/** Primera fecha de asistencia real (cualquiera de las 4 sesiones). */
export function asistioDate(row: RecruitRow): string | null {
  const ds = FUNNEL_STAGES[2].members.map(m => row.stages[m]).filter(Boolean) as string[]
  return ds.length ? ds.sort()[0] : null
}

/** Los atributos que no son de fecha; se aplican a todas las etapas por igual. */
function matchesAttrs(r: RecruitRow, f: RecruitFilters): boolean {
  if (f.sede    && r.sede    !== f.sede)    return false
  if (f.horario && r.horario !== f.horario) return false
  if (f.source  && r.source  !== f.source)  return false
  if (f.formulario && r.formulario !== f.formulario) return false
  return true
}

export interface AnchorWindow {
  /** Ventana de llamadas derivada. */
  llamadoFrom?: string
  llamadoTo?: string
  /** Rango del Solar tal como lo pidió el usuario. */
  solarFrom?: string
  solarTo?: string
  lookbackDays: number
}

export function resolveWindow(f: RecruitFilters): AnchorWindow {
  const lookbackDays = f.lookbackDays ?? DEFAULT_LOOKBACK_DAYS
  return {
    solarFrom: f.solarFrom,
    solarTo: f.solarTo,
    llamadoFrom: f.solarFrom ? shiftDays(f.solarFrom, -lookbackDays) : undefined,
    llamadoTo: f.solarTo ?? f.solarFrom,
    lookbackDays,
  }
}

/** Las cuatro poblaciones del funnel anclado. */
export interface Cohorts {
  llamados: RecruitRow[]
  citados: RecruitRow[]
  asistieron: RecruitRow[]
  conReunion: RecruitRow[]
  /** Citados para este Solar que nunca lo tomaron pero sí tuvieron reunión con
   *  mentor: el mentor les dio el Solar Academy directo. Cuentan como
   *  completados, no como no-shows. */
  fastTrack: RecruitRow[]
  /** Presentes en esa fecha sin importar para qué Solar estaban citados.
   *  Métrica de asistencia física, fuera del funnel. */
  presentesEnFecha: RecruitRow[]
  window: AnchorWindow
}

export function buildCohorts(rows: RecruitRow[], f: RecruitFilters): Cohorts {
  const w = resolveWindow(f)
  const base = rows.filter(r => matchesAttrs(r, f))

  const llamados = base.filter(r => inRange(r.stages.llamado, w.llamadoFrom, w.llamadoTo))

  // El ancla: los citados PARA este Solar. De aquí en adelante el funnel sigue
  // a esta misma cohorte, así que es una cadena de subconjuntos real.
  const citados = base.filter(r => inRange(r.stages.citado, w.solarFrom, w.solarTo))

  // El fast-track no deja fecha de asistencia: el mentor da el Solar Academy
  // directo. Sin esto se contarían como no-shows habiendo completado.
  const fastTrack = citados.filter(r => !asistioDate(r) && Boolean(r.stages.reunionMentor))
  const asistieron = citados.filter(r => Boolean(asistioDate(r)) || Boolean(r.stages.reunionMentor))
  const conReunion = asistieron.filter(r => r.stages.reunionMentor)

  // Quiénes estuvieron físicamente en esa fecha, vengan de la cita que vengan.
  // No es el funnel: hay Solares fuera de la cadencia semanal a los que llega
  // gente citada para otro día, y contarlos como numerador daba show rates
  // arriba de 100%.
  const presentesEnFecha = base.filter(r => inRange(asistioDate(r), w.solarFrom, w.solarTo))

  return { llamados, citados, asistieron, conReunion, fastTrack, presentesEnFecha, window: w }
}

/** Población para las vistas de detalle (pie de sources, tabla de mentores):
 *  todo el que estuvo involucrado con ese Solar, citado o presente. */
export function cohortUniverse(c: Cohorts): RecruitRow[] {
  const seen = new Set<string>()
  const out: RecruitRow[] = []
  for (const r of [...c.citados, ...c.presentesEnFecha]) {
    if (seen.has(r.recruitmentId)) continue
    seen.add(r.recruitmentId)
    out.push(r)
  }
  return out
}

// ─── Agregaciones ────────────────────────────────────────────────────────────

export interface FunnelStageResult {
  key: string
  label: string
  /** Qué población cuenta esta etapa, para que la barra no se lea como subconjunto. */
  hint: string
  count: number
  /** % respecto a la etapa anterior. null en la primera. */
  convFromPrev: number | null
  /** % respecto a la primera etapa. */
  convFromTop: number
  /** El % contra la etapa anterior compara dos poblaciones distintas, no un
   *  subconjunto. Solo aplica al salto Llamados → Citados. */
  crossPopulation: boolean
}

/**
 * ¿Las 4 sesiones del Solar Academy se sellan el mismo día?
 *
 * El formato cambió: en 2026 el Solar es un evento de un día que cubre los 4
 * módulos (854 de 855 con la misma fecha), pero en 2024–2025 eran sesiones
 * separadas con caída real entre ellas (op=2,850 → t1=2,626 → t2=2,201 →
 * cym=2,162). Así que el colapso no se puede hardcodear: se decide por la data
 * de la ventana seleccionada.
 */
export function sessionsCollapse(rows: RecruitRow[]): boolean {
  const conOp = rows.filter(r => r.stages.asistioOportunidad)
  if (conOp.length < 5) return true   // muy poca data: el colapso es lo simple
  const iguales = conOp.filter(r =>
    r.stages.asistioTrainingI === r.stages.asistioOportunidad &&
    r.stages.asistioTrainingII === r.stages.asistioOportunidad &&
    r.stages.asistioCreaYMax === r.stages.asistioOportunidad).length
  return iguales / conOp.length >= 0.9
}

const SESSION_LABELS: Record<StageKey, string> = {
  llamado:            'Llamados',
  citado:             'Citados',
  asistioOportunidad: 'Oportunidad',
  asistioTrainingI:   'Training I · Básicos',
  asistioTrainingII:  'Training II · Generando',
  asistioCreaYMax:    'Crea y Max',
  reunionMentor:      'Reunión con mentor',
}

export function buildFunnel(c: Cohorts): FunnelStageResult[] {
  const w = c.window
  const collapse = sessionsCollapse(c.asistieron)

  type Spec = { key: string; label: string; hint: string; rows: RecruitRow[]; cross: boolean }
  const specs: Spec[] = [
    { key: 'llamados', label: `Llamados (${w.lookbackDays}d antes)`, hint: w.llamadoFrom ? `llamadas del ${w.llamadoFrom} al ${w.llamadoTo}` : 'llamadas del período', rows: c.llamados, cross: false },
    { key: 'citados',  label: 'Citados para el Solar',               hint: 'tienen ese Solar como fecha de cita',                                                 rows: c.citados,  cross: true  },
  ]

  if (collapse) {
    specs.push({
      key: 'asistieron',
      label: 'Asistieron',
      hint: c.fastTrack.length ? `de los citados (+${c.fastTrack.length} por fast-track)` : 'de los citados',
      rows: c.asistieron,
      cross: false,
    })
  } else {
    // Las sesiones divergen en esta ventana: cada una es una etapa con su
    // propia caída, siempre contada sobre la cohorte citada.
    for (const k of ['asistioOportunidad', 'asistioTrainingI', 'asistioTrainingII', 'asistioCreaYMax'] as StageKey[]) {
      specs.push({
        key: k,
        label: SESSION_LABELS[k],
        hint: 'de los citados',
        rows: c.citados.filter(r => r.stages[k]),
        cross: false,
      })
    }
  }

  specs.push({
    key: 'reunion',
    label: 'Reunión con mentor',
    hint: 'de los que asistieron',
    rows: c.conReunion,
    cross: false,
  })

  const top = specs[0].rows.length || 0
  return specs.map((s, i) => {
    const prev = i > 0 ? specs[i - 1].rows.length : 0
    return {
      key: s.key,
      label: s.label,
      hint: s.hint,
      count: s.rows.length,
      convFromPrev: i === 0 ? null : prev ? (s.rows.length / prev) * 100 : 0,
      convFromTop: top ? (s.rows.length / top) * 100 : 0,
      crossPopulation: s.cross,
    }
  })
}

export interface SourceRow {
  source: string
  llamados: number
  citados: number
  asistieron: number
  salesTeam: number
}

export function buildSourceBreakdown(c: Cohorts): SourceRow[] {
  const map = new Map<string, SourceRow>()
  const bump = (r: RecruitRow, field: keyof Omit<SourceRow, 'source'>) => {
    let s = map.get(r.source)
    if (!s) { s = { source: r.source, llamados: 0, citados: 0, asistieron: 0, salesTeam: 0 }; map.set(r.source, s) }
    s[field]++
  }
  for (const r of c.llamados)   bump(r, 'llamados')
  for (const r of c.citados)    bump(r, 'citados')
  for (const r of c.asistieron) bump(r, 'asistieron')
  for (const r of cohortUniverse(c)) if (r.salesTeamCreatedDate) bump(r, 'salesTeam')
  return [...map.values()].sort((a, b) => b.citados - a.citados || b.llamados - a.llamados)
}

// ─── Desglose por dimensión ──────────────────────────────────────────────────

export type BreakdownDim = 'source' | 'sede' | 'formulario'

export const BREAKDOWN_DIMS: Array<{ key: BreakdownDim; label: string }> = [
  { key: 'source',     label: 'Source' },
  { key: 'sede',       label: 'Localidad' },
  { key: 'formulario', label: 'Formulario' },
]

export interface BreakdownRow {
  key: string
  llamados: number
  citados: number
  asistieron: number
  noShows: number
  fastTrack: number
  conReunion: number
  salesTeam: number
  /** Asistieron / Citados. Subconjunto real, nunca pasa de 100%. */
  showRate: number | null
  /** Citados / Llamados de la ventana. Cruza poblaciones (ver buildFunnel). */
  tasaCita: number | null
}

/**
 * Mismo funnel que la vista principal pero abierto por source o por localidad.
 * Cada fila usa exactamente las mismas cohortes, así que los totales cuadran
 * con los KPIs de arriba.
 */
export function buildBreakdown(c: Cohorts, dim: BreakdownDim): BreakdownRow[] {
  const keyOf = (r: RecruitRow) =>
    dim === 'source' ? r.source : dim === 'sede' ? r.sede : r.formulario
  const map = new Map<string, BreakdownRow>()

  const row = (k: string): BreakdownRow => {
    let x = map.get(k)
    if (!x) {
      x = { key: k, llamados: 0, citados: 0, asistieron: 0, noShows: 0, fastTrack: 0,
            conReunion: 0, salesTeam: 0, showRate: null, tasaCita: null }
      map.set(k, x)
    }
    return x
  }

  for (const r of c.llamados)   row(keyOf(r)).llamados++
  for (const r of c.citados)    row(keyOf(r)).citados++
  for (const r of c.asistieron) row(keyOf(r)).asistieron++
  for (const r of c.fastTrack)  row(keyOf(r)).fastTrack++
  for (const r of c.conReunion) row(keyOf(r)).conReunion++
  for (const r of cohortUniverse(c)) if (r.salesTeamCreatedDate) row(keyOf(r)).salesTeam++

  for (const x of map.values()) {
    x.noShows  = Math.max(x.citados - x.asistieron, 0)
    x.showRate = x.citados  ? (x.asistieron / x.citados) * 100 : null
    x.tasaCita = x.llamados ? (x.citados / x.llamados) * 100 : null
  }

  return [...map.values()].sort((a, b) => b.citados - a.citados || b.llamados - a.llamados)
}

export interface MentorRow {
  mentor: string
  /** Records de la cohorte con este mentor asignado. En la fila "Sin mentor"
   *  es 0: ahí no hay asignación que contar, y antes ese renglón sumaba a todo
   *  el que no tenía mentor (370 de 632 en sep–nov 2026) y el total de la
   *  columna terminaba siendo el tamaño de la cohorte, no los asignados. */
  asignados: number
  /** Personas en la fila (asignados o no). Solo se usa para ordenar. */
  personas: number
  asistieron: number
  reunionMentor: number
  salesTeam: number
  /** Graduados DEL PERÍODO con este mentor: llegaron a 4 puntos dentro del
   *  rango de fechas, vengan del Solar que vengan. Es el mismo conteo que el
   *  KPI "Graduados · 4 puntos", así que el total de la columna cuadra con él.
   *  Antes era "de la cohorte de estos Solares, cuántos ya graduaron", que para
   *  un mes reciente da casi 0 (nov 2026: 1 contra 11 del KPI). */
  graduados: number
  /** Hicieron una venta DESPUÉS de su Solar. */
  conVenta: number
}

export function buildMentorRoster(
  c: Cohorts,
  outcomes: Map<string, MemberOutcome> = new Map(),
  graduadosPeriodo: Array<Pick<GraduadoRow, 'mentor'>> = [],
): MentorRow[] {
  const asistieronIds = new Set(c.asistieron.map(r => r.recruitmentId))
  const map = new Map<string, MentorRow>()

  for (const r of cohortUniverse(c)) {
    const key = r.mentor || MENTOR_SIN_ASIGNAR
    let m = map.get(key)
    if (!m) { m = { mentor: key, asignados: 0, personas: 0, asistieron: 0, reunionMentor: 0, salesTeam: 0, graduados: 0, conVenta: 0 }; map.set(key, m) }
    m.personas++
    if (r.mentor) m.asignados++
    if (asistieronIds.has(r.recruitmentId)) m.asistieron++
    if (r.stages.reunionMentor) m.reunionMentor++
    if (r.salesTeamCreatedDate) m.salesTeam++
    const { primeraVenta } = outcomeDesdeSolar(r, outcomes)
    if (primeraVenta) m.conVenta++
  }
  // Los graduados del período pueden tener un mentor que no tiene a nadie en
  // estos Solares: se le abre su fila igual, con lo demás en 0.
  for (const g of graduadosPeriodo) {
    const key = g.mentor || MENTOR_SIN_ASIGNAR
    let m = map.get(key)
    if (!m) { m = { mentor: key, asignados: 0, personas: 0, asistieron: 0, reunionMentor: 0, salesTeam: 0, graduados: 0, conVenta: 0 }; map.set(key, m) }
    m.graduados++
  }
  // "Sin mentor" al final: no es un mentor, es lo que quedó sin asignar.
  return [...map.values()].sort((a, b) =>
    Number(a.mentor === MENTOR_SIN_ASIGNAR) - Number(b.mentor === MENTOR_SIN_ASIGNAR) ||
    b.asignados - a.asignados || b.asistieron - a.asistieron || b.graduados - a.graduados)
}

export interface RecruitKpis {
  llamados: number
  citados: number
  asistieron: number
  conReunion: number
  /** Citados / Llamados de la ventana. Rendimiento de la ventana de llamadas,
   *  no una conversión de subconjunto (ver crossPopulation). */
  tasaCita: number | null
  /** Cuántos de los citados salieron efectivamente de la ventana de llamadas.
   *  Es el puente honesto: si es muy bajo, la ventana es demasiado corta. */
  citadosDesdeVentana: number
  /** citadosDesdeVentana / citados */
  coberturaVentana: number | null
  /** Asistieron / Citados. Este sí es prácticamente un subconjunto: de los que
   *  asistieron, 162 de 174 estaban citados para el mismo día. */
  showRate: number | null
  noShows: number
  /** Completaron por fast-track (el mentor dio el Solar directo). */
  fastTrack: number
  /** Presentes en esa fecha, vengan de la cita que vengan. */
  presentesEnFecha: number
  /** De los presentes, cuántos estaban citados para este Solar. */
  presentesCitadosAqui: number
  /** De los que asistieron, cuántos ya llegaron a 4 puntos desde su Solar. */
  graduados: number
  /** De los que asistieron, cuántos ya vendieron desde su Solar. */
  conVenta: number
  /** De los que asistieron, cuántos ya eran vendedores graduados antes de su
   *  Solar. No cuentan en graduados ni en conVenta. */
  veteranos: number
  /** Graduados / Asistieron. Es una tasa de COHORTE: de los que tomaron este
   *  Solar, cuántos ya llegaron a 4 puntos. Como eso toma meses, un Solar
   *  reciente va a dar casi 0 — eso no es una caída, es que todavía no pasó el
   *  tiempo. Para contar graduaciones por mes está getGraduadosEnRango(). */
  tasaGraduacion: number | null
  /**
   * Con venta / Asistieron. El denominador NO son los graduados: un Trainee
   * puede vender sin haber sido promovido a Consultor, así que las ventas no
   * son subconjunto de las graduaciones. Medido en la ventana de jun–sep 2026:
   * 14 con venta contra 5 graduados, o sea un 280% si se dividiera por
   * graduados. Ambas tasas comparten denominador para ser comparables.
   */
  tasaPrimeraVenta: number | null
  /** Mediana de días desde la asistencia hasta la primera venta. */
  diasMedianosPrimeraVenta: number | null
}

export function buildKpis(c: Cohorts, outcomes: Map<string, MemberOutcome> = new Map()): RecruitKpis {
  const llamados   = c.llamados.length
  const citados    = c.citados.length
  const asistieron = c.asistieron.length

  // El solapamiento real entre la ventana de llamadas y los citados.
  const llamadosIds = new Set(c.llamados.map(r => r.recruitmentId))
  const citadosIds  = new Set(c.citados.map(r => r.recruitmentId))
  const citadosDesdeVentana = c.citados.filter(r => llamadosIds.has(r.recruitmentId)).length

  let graduados = 0, conVenta = 0, veteranos = 0
  const lags: number[] = []
  for (const r of c.asistieron) {
    const { base, veterano, primeraVenta, graduacion } = outcomeDesdeSolar(r, outcomes)
    if (veterano) veteranos++
    if (graduacion) graduados++
    if (primeraVenta && base) {
      conVenta++
      lags.push(Math.round((Date.parse(primeraVenta) - Date.parse(base)) / 86_400_000))
    }
  }

  return {
    llamados, citados, asistieron,
    conReunion: c.conReunion.length,
    tasaCita: llamados ? (citados / llamados) * 100 : null,
    citadosDesdeVentana,
    coberturaVentana: citados ? (citadosDesdeVentana / citados) * 100 : null,
    showRate: citados ? (asistieron / citados) * 100 : null,
    noShows: Math.max(citados - asistieron, 0),
    fastTrack: c.fastTrack.length,
    presentesEnFecha: c.presentesEnFecha.length,
    presentesCitadosAqui: c.presentesEnFecha.filter(r => citadosIds.has(r.recruitmentId)).length,
    graduados, conVenta, veteranos,
    tasaGraduacion:   asistieron ? (graduados / asistieron) * 100 : null,
    tasaPrimeraVenta: asistieron ? (conVenta / asistieron) * 100 : null,
    diasMedianosPrimeraVenta: median(lags),
  }
}

function median(xs: number[]): number | null {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2)
}

// ─── Opciones de filtro ──────────────────────────────────────────────────────

export interface SolarDate {
  date: string
  asistieron: number
}

/** Un Solar "real" para efectos del ancla por defecto y de los atajos. */
export const SOLAR_MIN_ASISTENTES = 5

/** El Solar más reciente con volumen real; si ninguno llega al piso, el más
 *  reciente que haya. */
export function defaultSolarDate(dates: SolarDate[]): string | null {
  return dates.find(d => d.asistieron >= SOLAR_MIN_ASISTENTES)?.date ?? dates[0]?.date ?? null
}

export interface FilterOptions {
  sedes: string[]
  horarios: SolarAcademyHorario[]
  sources: string[]
  formularios: string[]
  /**
   * Fechas con asistencia registrada, más nuevas primero, con cuántos
   * asistieron. El conteo importa: además de los Solares reales (miércoles,
   * 13–14 asistentes) la data trae fechas sueltas de 1–2 personas — alguien que
   * tomó la academia fuera de cadencia. Anclar el dashboard en la fecha máxima
   * sin mirar el volumen lo abría en un funnel de 1.
   */
  solarDates: SolarDate[]
}

/** Derivadas de la data, nunca de una lista fija: una sede o source nuevo en
 *  Zoho debe aparecer en el dashboard, no desaparecer. */
export function buildFilterOptions(rows: RecruitRow[]): FilterOptions {
  const sedes = sortSedes([...new Set(rows.map(r => r.sede))])
  const horarios = (['Diurno', 'Nocturno'] as SolarAcademyHorario[])
    .filter(h => rows.some(r => r.horario === h))
  const sources = [...new Set(rows.map(r => r.source))].sort((a, b) => a.localeCompare(b, 'es'))
  const formularios = [...new Set(rows.map(r => r.formulario))].sort((a, b) => a.localeCompare(b, 'es'))
  const conteo = new Map<string, number>()
  for (const r of rows) {
    const d = asistioDate(r)
    if (d) conteo.set(d, (conteo.get(d) ?? 0) + 1)
  }
  const solarDates: SolarDate[] = [...conteo.entries()]
    .map(([date, asistieron]) => ({ date, asistieron }))
    .sort((a, b) => b.date.localeCompare(a.date))
  return { sedes, horarios, sources, formularios, solarDates }
}

// ─── Resultados en Sales Team (graduación y primera venta) ───────────────────
//
// GRADUAR = LLEGAR A 4 PUNTOS (ver la regla abajo). Contando deals, la data lo
// confirmaba: de los 62 promovidos a Consultor en 2026, la mediana entre su 4ta
// venta y la promoción en Zoho era 0 días. La fecha de promoción
// (consultor_start_date) se queda solo como referencia porque es ruidosa: 9 de
// esos 62 fueron promovidos con 0 ventas, y hay Gerentes sin fecha que antes
// contaban como "graduados" solo por su rol.
//
// LAS VENTAS SE CUENTAN DESDE EL SOLAR DE LA PERSONA. Hay gente que regresa:
// vendedores de 2019–2023 que vuelven a pasar por el Solar. Medido en los
// Solares de sep–nov 2026, 14 de los 22 "con venta" tenían su primera venta
// ANTES de ese Solar (una de 2019), y 6 de los 16 "graduados" ya eran Consultor
// desde antes. Todo eso se le acreditaba al mentor nuevo.
//
// VETERANOS: quien ya tenía 4+ puntos ANTES de su Solar ya se graduó antes, así
// que no cuenta ni como graduado ni con "1ra venta". El Solar del 18 nov 2026
// trajo a Gerentes de años (varios son su propio mentor) que, sin esta regla,
// "graduaban" en 12 días.

// GRADUAR = LLEGAR A 4 PUNTOS, no a 4 deals. Cada venta vale:
//
//   cierre < 2027-01-01  → por pipeline: Water Products y PPS (Anker) = 0.5,
//                          todo lo demás (Solar, Roofing…) = 1
//   cierre ≥ 2027-01-01  → por monto: ≥ $10,000 = 1, menos (o sin monto) = 0.5,
//                          sin importar el pipeline
//
// El pipeline 'Service' no es una venta (2,968 deals activos en 2026, todos sin
// monto) y no suma, igual que en lib/comisiones.ts. Medido en los 21 graduados
// de sep–nov 2026 contando deals: 12 tenían Water/PPS entre sus 4 ventas.

export const PUNTOS_PARA_GRADUAR = 4
/** Desde esta fecha de cierre los puntos se dan por monto, no por pipeline. */
export const CORTE_PUNTOS_POR_MONTO = '2027-01-01'
export const MONTO_PUNTO_COMPLETO = 10_000

/** Misma regla que PUNTOS_SQL, para TS. */
export function puntosVenta(fecha: string, pipeline: string | null, monto: number | null): number {
  if (fecha >= CORTE_PUNTOS_POR_MONTO) return (monto ?? 0) >= MONTO_PUNTO_COMPLETO ? 1 : 0.5
  const p = (pipeline ?? '').toLowerCase()
  return p.includes('water') || p.includes('pps') || p.includes('anker') ? 0.5 : 1
}

const PUNTOS_SQL = (d: string, pipeline: string, monto: string) => `
  CASE
    WHEN ${d} >= '${CORTE_PUNTOS_POR_MONTO}'
      THEN CASE WHEN COALESCE(${monto}, 0) >= ${MONTO_PUNTO_COMPLETO} THEN 1.0 ELSE 0.5 END
    WHEN LOWER(COALESCE(${pipeline}, '')) LIKE '%water%'
      OR LOWER(COALESCE(${pipeline}, '')) LIKE '%pps%'
      OR LOWER(COALESCE(${pipeline}, '')) LIKE '%anker%'
      THEN 0.5
    ELSE 1.0
  END`

export interface VentaPuntos {
  fecha: string
  puntos: number
}

export interface MemberOutcome {
  memberId: string
  /** Sus ventas activas (un deal = una venta) con sus puntos, ordenadas por
   *  fecha. Activa = sin on_hold y stage <> 'Cancelled'; sin pipeline Service. */
  ventas: VentaPuntos[]
}

/** La fecha desde la que se le cuentan resultados a un record: su Solar. Si no
 *  asistió, la reunión con mentor (fast-track). */
export function solarBase(r: RecruitRow): string | null {
  return asistioDate(r) ?? r.stages.reunionMentor ?? null
}

export interface OutcomeDesdeSolar {
  base: string | null
  /** Ya tenía PUNTOS_PARA_GRADUAR puntos antes de este Solar. */
  veterano: boolean
  primeraVenta: string | null
  /** Fecha de la venta con la que llegó a 4 puntos desde el Solar, o null. */
  graduacion: string | null
  /** Ventas desde el Solar (todas, en orden). Vacío si es veterano. */
  ventasDesde: VentaPuntos[]
  /** Puntos acumulados desde el Solar (todas sus ventas, no solo hasta graduar). */
  puntos: number
}

export function outcomeDesdeSolar(r: RecruitRow, outcomes: Map<string, MemberOutcome>): OutcomeDesdeSolar {
  const base = solarBase(r)
  const o = r.salesTeamMatchingId ? outcomes.get(r.salesTeamMatchingId) : undefined
  const vacio = { veterano: false, primeraVenta: null, graduacion: null, ventasDesde: [], puntos: 0 }
  if (!base || !o) return { base, ...vacio }
  const previas = o.ventas.filter(v => v.fecha < base).reduce((s, v) => s + v.puntos, 0)
  if (previas >= PUNTOS_PARA_GRADUAR) return { base, ...vacio, veterano: true }
  const desde = o.ventas.filter(v => v.fecha >= base)
  let acum = 0, graduacion: string | null = null
  for (const v of desde) {
    acum += v.puntos
    if (graduacion === null && acum >= PUNTOS_PARA_GRADUAR) graduacion = v.fecha
  }
  return { base, veterano: false, primeraVenta: desde[0]?.fecha ?? null, graduacion, ventasDesde: desde, puntos: acum }
}

// ─── Vista por recluta ───────────────────────────────────────────────────────
//
// Sección con filtros PROPIOS, independiente del filtro principal: un renglón
// por recluta con mentor asignado que asistió al Career Opportunity (el Solar
// Academy) dentro del rango que se elija ahí. Las columnas 1ra–4ta venta
// cuentan VENTAS (un deal = una venta); los puntos solo deciden la graduación,
// igual que en el resto del módulo.

export type TraineeEstado = 'sin-match' | 'sin-venta' | 'en-progreso' | 'graduado' | 'veterano'

export interface TraineeRow {
  recruitmentId: string
  nombre: string
  mentor: string | null
  sede: string | null
  source: string | null
  /** Fecha de asistencia al Career Opportunity (desde aquí se cuentan ventas). */
  solar: string | null
  reunionMentor: string | null
  salesTeam: string | null
  /** Fechas de cada venta desde el Solar, en orden. */
  ventas: string[]
  puntos: number
  graduacion: string | null
  estado: TraineeEstado
}

export function buildTraineeRows(rows: RecruitRow[], outcomes: Map<string, MemberOutcome> = new Map()): TraineeRow[] {
  const out = rows.map((r): TraineeRow => {
    const o = outcomeDesdeSolar(r, outcomes)
    const matched = Boolean(r.salesTeamMatchingId && outcomes.has(r.salesTeamMatchingId))
    const estado: TraineeEstado =
      o.veterano ? 'veterano'
      : o.graduacion ? 'graduado'
      : o.ventasDesde.length ? 'en-progreso'
      : matched ? 'sin-venta'
      : 'sin-match'
    return {
      recruitmentId: r.recruitmentId,
      nombre: r.name,
      mentor: r.mentor || null,
      sede: r.sede || null,
      source: r.source && r.source !== SOURCE_VACIO ? r.source : null,
      solar: o.base,
      reunionMentor: r.stages.reunionMentor,
      salesTeam: r.salesTeamCreatedDate,
      ventas: o.ventasDesde.map(v => v.fecha),
      puntos: o.puntos,
      graduacion: o.graduacion,
      estado,
    }
  })
  return out.sort((a, b) =>
    (a.mentor ?? '').localeCompare(b.mentor ?? '', 'es') ||
    b.puntos - a.puntos || b.ventas.length - a.ventas.length ||
    a.nombre.localeCompare(b.nombre, 'es'))
}

export interface ReclutasConMentor {
  from: string
  to: string
  rows: TraineeRow[]
  outcomesDisponibles: boolean
}

/**
 * Reclutas con mentor que asistieron al Career Opportunity entre from y to,
 * sin los filtros del dashboard. "Asistió" usa la primera de las 4 sesiones
 * (asistioDate), igual que el funnel; el Solar es un evento de un día.
 */
export async function getReclutasConMentor(from: string, to: string): Promise<ReclutasConMentor> {
  let rows: RecruitRow[]
  if (await recruitTableExists()) {
    const pool = getRedshiftPool()
    const res = await pool.query(
      `${SELECT_ROW}
       WHERE st.mentor_asignado_id IS NOT NULL
         AND ${ASISTIO_SQL} BETWEEN DATEADD(day, -7, $1::date) AND DATEADD(day, 7, $2::date)`,
      [from, to],
    )
    rows = res.rows.map(mapRow)
  } else {
    rows = loadFromFixture()
  }
  // El filtro exacto va en TS con asistioDate (la más temprana de las sesiones);
  // el SQL trae un margen porque COALESCE toma la primera columna no nula.
  rows = rows.filter(r => r.mentor && inRange(asistioDate(r), from, to))

  const ids = [...new Set(rows.map(r => r.salesTeamMatchingId).filter((x): x is string => Boolean(x)))]
  let outcomes = new Map<string, MemberOutcome>()
  try {
    outcomes = await getMemberOutcomes(ids)
  } catch (err) {
    console.error('[reclutamiento] outcomes de reclutas no disponibles:', (err as Error).message)
  }
  return { from, to, rows: buildTraineeRows(rows, outcomes), outcomesDisponibles: outcomes.size > 0 }
}

/** Ventas activas por email, deduplicadas por deal, con sus puntos. El filtro
 *  por email va dentro del CTE para no agrupar todo fact_deals. */
const VENTAS_CTE = (emailsSql: string) => `
    ventas AS (
      SELECT x.em, x.zoho_deal_id, x.d, x.pipeline, x.monto,
             -- Tipo explícito: sin él Redshift infiere numeric(2,1) y la suma se
             -- desborda al pasar de 9.5 puntos.
             CAST(${PUNTOS_SQL('x.d', 'x.pipeline', 'x.monto')} AS DECIMAL(12,1)) AS puntos
      FROM (
        SELECT LOWER(ds.sale_rep_email) AS em,
               fd.zoho_deal_id,
               MIN(fd.closing_date)     AS d,
               MAX(dp.pipeline)         AS pipeline,
               MAX(fd.amount)           AS monto
        FROM dwh.fact_deals fd
        JOIN dwh.dim_staff ds
          ON ds.id_staff = fd.id_staff AND ds.is_current = true
        JOIN dwh.dim_status_reason dsr
          ON dsr.id_status_reason = fd.id_status_reason AND dsr.is_current = true
        LEFT JOIN dwh.dim_profiles dp
          ON dp.id_profile = fd.id_profile
        WHERE dsr.on_hold_status IS NULL
          AND COALESCE(dsr.stage, '') <> 'Cancelled'
          AND COALESCE(dp.pipeline, '') <> 'Service'
          AND fd.closing_date IS NOT NULL
          AND LOWER(ds.sale_rep_email) IN (${emailsSql})
        GROUP BY 1, 2
      ) x
    )`

/**
 * Para los reclutas que ya hicieron matching a Sales Team, trae las fechas de
 * todas sus ventas. Qué cuenta como "primera venta" o "graduación" depende del
 * Solar de cada record, así que se decide en outcomeDesdeSolar(), no aquí.
 *
 * Ojo con el fan-out documentado en lib/redshift.ts: hay emails duplicados en
 * dim_sales_team_member, así que las ventas se deduplican por deal.
 */
export async function getMemberOutcomes(memberIds: string[]): Promise<Map<string, MemberOutcome>> {
  const out = new Map<string, MemberOutcome>()
  if (!memberIds.length) return out

  const pool = getRedshiftPool()
  const { rows } = await pool.query(
    `
    WITH stm AS (
      SELECT member_id, LOWER(email) AS em
      FROM dw_zoho.dim_sales_team_member
      WHERE member_id = ANY($1)
    ),
    ${VENTAS_CTE('SELECT em FROM stm')}
    SELECT stm.member_id, v.d, v.puntos
    FROM stm
    LEFT JOIN ventas v ON v.em = stm.em
    `,
    [memberIds],
  )

  for (const r of rows) {
    const id = String(r.member_id)
    let o = out.get(id)
    if (!o) { o = { memberId: id, ventas: [] }; out.set(id, o) }
    if (r.d) o.ventas.push({ fecha: toIso(r.d), puntos: Number(r.puntos) })
  }
  for (const o of out.values()) o.ventas.sort((a, b) => a.fecha.localeCompare(b.fecha))
  return out
}

// ─── Carga desde Redshift ────────────────────────────────────────────────────
//
// El ETL entregó un star schema en el schema `sales_recruitment`, no la tabla
// plana que pedimos: fact_sales_recruitment + 7 dimensiones (dim_recruit,
// _source, _geography, _staff, _profile, _timeline, _audit). El fact es el
// spine y ya resuelve a la fila vigente de cada SCD-2 — verificado: el join
// completo devuelve 59,971 filas de 59,971, sin fan-out, así que no hace falta
// repetir `is_current = true` por esta ruta.
//
// Son ~60,000 records, demasiados para cargarlos en memoria por request. La
// query trae solo la rebanada relevante a la ventana seleccionada; el cálculo
// de cohortes sigue en TS sobre ese subconjunto.

const SR = 'sales_recruitment'

/** Ventana por defecto cuando no hay ancla de fecha. */
export const NO_ANCHOR_MONTHS = 3

/** Columnas del timeline, en el mismo orden que STAGE_KEYS. */
const STAGE_COLUMNS: Record<StageKey, string> = {
  llamado:            'llamado',
  citado:             'citado',
  asistioOportunidad: 'asistio_oportunidad',
  asistioTrainingI:   'asistio_training1_basicos',
  asistioTrainingII:  'asistio_training2_generando',
  asistioCreaYMax:    'asistio_crea_y_max',
  reunionMentor:      'reunion_con_mentor',
}

let _schemaExists: boolean | null = null

/** Probe cacheado en módulo, igual que _hdUnitsAvailable en lib/finance.ts. */
export async function recruitTableExists(): Promise<boolean> {
  if (_schemaExists !== null) return _schemaExists
  try {
    const pool = getRedshiftPool()
    const { rows } = await pool.query(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema = $1 AND table_name = 'fact_sales_recruitment'`,
      [SR],
    )
    _schemaExists = rows.length > 0
  } catch {
    _schemaExists = false
  }
  return _schemaExists
}

export type RecruitSource = 'redshift' | 'fixture' | 'none'

const SELECT_ROW = `
  SELECT f.zoho_recruitment_id,
         r.sales_recruitment_name,
         r.nombre_completo,
         r.recruitment_status,
         src.source,
         src.form_id,
         g.presencial_o_virtual,
         g.ciudad,
         mentor.full_name        AS mentor_nombre,
         st.sales_team_matching_id,
         t.llamado,
         t.citado,
         t.asistio_oportunidad,
         t.asistio_training1_basicos,
         t.asistio_training2_generando,
         t.asistio_crea_y_max,
         t.reunion_con_mentor,
         t.sales_team_created_date
  FROM ${SR}.fact_sales_recruitment f
  JOIN ${SR}.dim_recruit_timeline  t   ON t.id_recruit_timeline    = f.id_recruit_timeline
  JOIN ${SR}.dim_recruit           r   ON r.id_recruit             = f.id_recruit
  LEFT JOIN ${SR}.dim_recruit_source    src ON src.id_recruit_source    = f.id_recruit_source
  LEFT JOIN ${SR}.dim_recruit_geography g   ON g.id_recruit_geography   = f.id_recruit_geography
  LEFT JOIN ${SR}.dim_recruit_staff     st  ON st.id_recruit_staff      = f.id_recruit_staff
  LEFT JOIN dw_zoho.dim_sales_team_member mentor ON mentor.member_id = st.mentor_asignado_id`

/** Cualquiera de las 4 sesiones sirve como "asistió". */
const ASISTIO_SQL = `COALESCE(t.asistio_oportunidad, t.asistio_training1_basicos,
                              t.asistio_training2_generando, t.asistio_crea_y_max)`

export interface RecruitDataset {
  rows: RecruitRow[]
  source: RecruitSource
  lastDate: string | null
}

/**
 * Trae solo los records que alguna cohorte de esta ventana puede necesitar:
 * llamados dentro de la ventana de llamadas, citados para el Solar, o presentes
 * en esas fechas. Sin ancla cae a los últimos 18 meses para no arrastrar la
 * historia completa (hay `llamado` de 1945 en la data).
 */
export async function loadRecruitRows(f: RecruitFilters = {}): Promise<RecruitDataset> {
  if (!(await recruitTableExists())) {
    const rows = loadFromFixture()
    return { rows, source: rows.length ? 'fixture' : 'none', lastDate: maxDate(rows) }
  }

  const w = resolveWindow(f)
  const pool = getRedshiftPool()

  let where: string
  const params: string[] = []
  if (w.solarFrom || w.solarTo) {
    const sFrom = w.solarFrom ?? '1900-01-01'
    const sTo   = w.solarTo   ?? '2999-12-31'
    const lFrom = w.llamadoFrom ?? sFrom
    const lTo   = w.llamadoTo   ?? sTo
    params.push(lFrom, lTo, sFrom, sTo)
    where = `WHERE (t.llamado BETWEEN $1 AND $2)
                OR (t.citado  BETWEEN $3 AND $4)
                OR (${ASISTIO_SQL} BETWEEN $3 AND $4)`
  } else {
    // Sin ancla no se traen los 60k records: con 18 meses la query tardaba 31s
    // y devolvía 16,150 filas. Tres meses baja a ~2.4s. La UI etiqueta este
    // caso como "Últimos 3 meses", no como "Todos", para no mentir.
    where = `WHERE COALESCE(t.citado, ${ASISTIO_SQL}, t.llamado) >= DATEADD(month, -${NO_ANCHOR_MONTHS}, CURRENT_DATE)`
  }

  const { rows } = await pool.query(`${SELECT_ROW}\n  ${where}`, params)
  const mapped = rows.map(mapRow)
  return { rows: mapped, source: 'redshift', lastDate: maxDate(mapped) }
}

// ─── Graduados por fecha en que llegaron a 4 puntos ──────────────────────────
//
// Eje de fecha independiente del ancla del Solar, a propósito.
//
// El resto del dashboard sigue una cohorte: se fija una fecha de Solar y todo
// se mide sobre la gente que pasó por ahí. Para graduaciones eso esconde casi
// todo, porque llegar a 4 puntos toma meses. Aquí se cuenta a todo recluta
// que llegó a 4 puntos (contados desde su Solar) dentro del rango, sin importar cuándo
// tomó el Solar.
//
// Solo cuenta gente con record de reclutamiento: es un KPI de Solar Academy,
// no de toda la fuerza de ventas. Si alguien pasó por más de un Solar se toma
// el más reciente que sea anterior al fin del rango.

export interface GraduadoRow {
  memberId: string
  nombre: string
  /** ISO date de la venta con la que llegó a 4 puntos desde el Solar. Es el
   *  eje de la tabla. (Nombre heredado de cuando se contaban 4 ventas.) */
  graduacion: string
  /** Promoción a Consultor en Zoho, solo de referencia. */
  promocionZoho: string | null
  rol: string | null
  solar: string
  diasDesdeSolar: number
  source: string | null
  sede: string | null
  mentor: string | null
  /** Las ventas (desde el Solar) con las que llegó a 4 puntos, en orden. Son
   *  4 si todas valen 1, hasta 8 si todas valen 0.5. */
  ventas: VentaDetalle[]
}

export interface VentaDetalle {
  /** Qué número de venta fue desde el Solar (1, 2, 3…). */
  n: number
  fecha: string
  dealId: string
  pipeline: string | null
  /** 1 o 0.5 según la regla de puntos. */
  puntos: number
  /** Puntos acumulados desde el Solar incluyendo esta venta. */
  acumulado: number
  stage: string | null
  monto: number | null
  kw: number | null
  baterias: number | null
  linkCrm: string | null
}

export interface GraduadosPeriodo {
  from: string
  to: string
  rows: GraduadoRow[]
  /** Mediana de días Solar → 4 puntos. */
  diasMedianos: number | null
  /** Cuántos quedaron fuera por los filtros de atributo. */
  excluidosPorFiltro: number
  /** Llegaron a 4 puntos desde su Solar en el rango, pero ya tenían 4+ antes:
   *  vendedores que regresan, no graduaciones nuevas. */
  veteranos: number
  /** El detalle de esos veteranos (sin filtros de atributo). No entran en
   *  `rows`; el reporte de comisiones decide caso a caso si cuentan. */
  veteranoRows: VeteranoRow[]
}

export interface VeteranoRow extends GraduadoRow {
  /** PUNTOS que ya tenía antes de su Solar. (Nombre heredado de cuando se
   *  contaban ventas; lo usa lib/comisiones.ts.) */
  ventasPrevias: number
}

/** Hoy en ISO, en UTC — mismo criterio que toIso() para fechas de calendario. */
function todayIso(): string {
  const d = new Date()
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

function monthsAgoIso(n: number): string {
  const d = new Date()
  d.setUTCMonth(d.getUTCMonth() - n)
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

/** El rango de graduación: el del Solar si hay ancla, si no la misma ventana
 *  por defecto que usa loadRecruitRows. */
export function resolveGradRange(f: RecruitFilters): { from: string; to: string } {
  if (f.solarFrom || f.solarTo) {
    return { from: f.solarFrom ?? '1900-01-01', to: f.solarTo ?? f.solarFrom ?? todayIso() }
  }
  return { from: monthsAgoIso(NO_ANCHOR_MONTHS), to: todayIso() }
}

/** Igual que solarBase(): asistencia, o la reunión con mentor si fue fast-track. */
const SOLAR_BASE_SQL = `COALESCE(${ASISTIO_SQL}, t.reunion_con_mentor)`

export async function getGraduadosEnRango(f: RecruitFilters = {}): Promise<GraduadosPeriodo> {
  const { from, to } = resolveGradRange(f)
  const vacio: GraduadosPeriodo = { from, to, rows: [], diasMedianos: null, excluidosPorFiltro: 0, veteranos: 0, veteranoRows: [] }
  if (!(await recruitTableExists())) return vacio

  const base = SOLAR_BASE_SQL
  const pool = getRedshiftPool()
  const { rows } = await pool.query(
    `
    WITH rec AS (
      SELECT st.sales_team_matching_id AS mid,
             ${base}                   AS solar,
             src.source,
             src.form_id,
             g.presencial_o_virtual,
             mentor.full_name          AS mentor_nombre,
             ROW_NUMBER() OVER (PARTITION BY st.sales_team_matching_id ORDER BY ${base} DESC) AS rk
      FROM ${SR}.fact_sales_recruitment f
      JOIN ${SR}.dim_recruit_timeline   t   ON t.id_recruit_timeline   = f.id_recruit_timeline
      JOIN ${SR}.dim_recruit_staff      st  ON st.id_recruit_staff     = f.id_recruit_staff
      LEFT JOIN ${SR}.dim_recruit_source    src ON src.id_recruit_source    = f.id_recruit_source
      LEFT JOIN ${SR}.dim_recruit_geography g   ON g.id_recruit_geography   = f.id_recruit_geography
      LEFT JOIN dw_zoho.dim_sales_team_member mentor ON mentor.member_id = st.mentor_asignado_id
      WHERE st.sales_team_matching_id IS NOT NULL
        AND ${base} <= $2
    ),
    r1 AS (
      SELECT rec.*, m.full_name, m.sales_role, m.consultor_start_date, LOWER(m.email) AS em
      FROM rec
      JOIN dw_zoho.dim_sales_team_member m ON m.member_id = rec.mid
      WHERE rec.rk = 1
    ),
    ${VENTAS_CTE('SELECT em FROM r1')},
    previas AS (
      SELECT r1.mid, SUM(v.puntos) AS n
      FROM r1
      JOIN ventas v ON v.em = r1.em AND v.d < r1.solar
      GROUP BY 1
    ),
    n AS (
      SELECT r1.mid, v.d, v.zoho_deal_id, v.pipeline, v.puntos,
             ROW_NUMBER() OVER (PARTITION BY r1.mid ORDER BY v.d, v.zoho_deal_id) AS rn,
             SUM(v.puntos) OVER (PARTITION BY r1.mid ORDER BY v.d, v.zoho_deal_id
                                 ROWS UNBOUNDED PRECEDING) AS acum
      FROM r1
      JOIN ventas v ON v.em = r1.em AND v.d >= r1.solar
    ),
    -- La venta que cruza los 4 puntos: con ella llega, sin ella no.
    grad AS (
      SELECT mid FROM n
      WHERE acum >= ${PUNTOS_PARA_GRADUAR} AND acum - puntos < ${PUNTOS_PARA_GRADUAR}
        AND d BETWEEN $1 AND $2
    ),
    -- Detalle de las ventas con las que graduó. fact_deals puede traer más de
    -- una fila por deal, así que se colapsa por zoho_deal_id.
    det AS (
      SELECT fd.zoho_deal_id,
             MAX(fd.amount)          AS monto,
             MAX(fd.system_size_kw1) AS kw,
             MAX(fd.battery_qty)     AS baterias,
             MAX(fd.link_crm)        AS link_crm,
             MAX(dsr.stage)          AS stage
      FROM dwh.fact_deals fd
      JOIN dwh.dim_status_reason dsr
        ON dsr.id_status_reason = fd.id_status_reason AND dsr.is_current = true
      WHERE fd.zoho_deal_id IN (
        SELECT n.zoho_deal_id FROM n JOIN grad ON grad.mid = n.mid
        WHERE n.acum - n.puntos < ${PUNTOS_PARA_GRADUAR})
      GROUP BY 1
    )
    SELECT r1.mid AS member_id, r1.full_name, r1.sales_role,
           LEFT(r1.consultor_start_date, 10) AS promocion,
           r1.solar, r1.source, r1.form_id, r1.presencial_o_virtual, r1.mentor_nombre,
           COALESCE(p.n, 0) AS previas,
           n.rn, n.d, n.zoho_deal_id, n.pipeline, n.puntos, n.acum,
           det.monto, det.kw, det.baterias, det.link_crm, det.stage
    FROM n
    JOIN grad ON grad.mid = n.mid
    JOIN r1   ON r1.mid   = n.mid
    LEFT JOIN previas p ON p.mid = n.mid
    LEFT JOIN det ON det.zoho_deal_id = n.zoho_deal_id
    WHERE n.acum - n.puntos < ${PUNTOS_PARA_GRADUAR}
    ORDER BY n.mid, n.rn
    `,
    [from, to],
  )

  // Una fila por venta hasta la que cruza los 4 puntos: se agrupan por persona.
  const porMiembro = new Map<string, Record<string, unknown>[]>()
  for (const r of rows as Record<string, unknown>[]) {
    const k = String(r.member_id)
    const arr = porMiembro.get(k) ?? []
    arr.push(r)
    porMiembro.set(k, arr)
  }
  const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v))
  const personas = [...porMiembro.values()].map(vs => {
    vs.sort((a, b) => Number(a.rn) - Number(b.rn))
    const ventas: VentaDetalle[] = vs.map(v => ({
      n: Number(v.rn),
      fecha: toIso(v.d),
      dealId: String(v.zoho_deal_id ?? ''),
      pipeline: (v.pipeline as string) || null,
      puntos: Number(v.puntos),
      acumulado: Number(v.acum),
      stage: (v.stage as string) || null,
      monto: num(v.monto),
      // system_size_kw1 viene en watts pese al nombre (3280 = 3.28 kW).
      kw: num(v.kw) !== null ? Number(v.kw) / 1000 : null,
      baterias: num(v.baterias),
      linkCrm: (v.link_crm as string) || null,
    }))
    const ultima: Record<string, unknown> = { ...vs[vs.length - 1], graduacion: vs[vs.length - 1].d }
    return Object.assign(ultima, { ventas })
  })

  const esVeterano = (r: Record<string, unknown>) => Number(r.previas) >= PUNTOS_PARA_GRADUAR
  const veteranosRaw = personas.filter(esVeterano)
  const nuevos = personas.filter(r => !esVeterano(r))

  const toRow = (r: (typeof personas)[number]): GraduadoRow & { horario: SolarAcademyHorario; formulario: string } => {
    const { sede, horario } = parseSolarAcademySede((r.presencial_o_virtual as string) ?? null)
    const solar = toIso(r.solar)
    const graduacion = toIso(r.graduacion)
    return {
      memberId: String(r.member_id),
      nombre: (r.full_name as string) || '—',
      graduacion,
      promocionZoho: r.promocion ? String(r.promocion) : null,
      rol: (r.sales_role as string) || null,
      solar,
      diasDesdeSolar: Math.round((Date.parse(graduacion) - Date.parse(solar)) / 86_400_000),
      source: r.source ? String(r.source).trim() || null : null,
      sede: r.presencial_o_virtual ? sede : null,
      mentor: ((r.mentor_nombre as string) ?? '').trim() || null,
      ventas: r.ventas,
      horario,
      formulario: formLabel((r.form_id as string) ?? null),
    }
  }

  const todos = nuevos.map(toRow)
  const veteranoRows: VeteranoRow[] = veteranosRaw
    .map(r => {
      const { horario, formulario, ...rest } = toRow(r); void horario; void formulario
      return { ...rest, ventasPrevias: Number(r.previas) }
    })
    .sort((a, b) => a.graduacion.localeCompare(b.graduacion) || a.nombre.localeCompare(b.nombre, 'es'))

  // Mismos filtros de atributo que el resto del dashboard. Antes solo se
  // aplicaban sede y source; horario y formulario se ignoraban en silencio.
  const filtradas = todos.filter(r => {
    if (f.sede       && r.sede       !== f.sede)       return false
    if (f.horario    && r.horario    !== f.horario)    return false
    if (f.source     && (r.source ?? SOURCE_VACIO) !== f.source) return false
    if (f.formulario && r.formulario !== f.formulario) return false
    return true
  })

  return {
    from, to,
    rows: filtradas
      .map(r => { const { horario, formulario, ...rest } = r; void horario; void formulario; return rest })
      .sort((a, b) => a.graduacion.localeCompare(b.graduacion) || a.nombre.localeCompare(b.nombre, 'es')),
    diasMedianos: median(filtradas.map(r => r.diasDesdeSolar)),
    excluidosPorFiltro: todos.length - filtradas.length,
    veteranos: veteranoRows.length,
    veteranoRows,
  }
}

/** Opciones de los filtros, sobre el universo completo y en una sola query. */
export async function getFilterOptions(): Promise<FilterOptions> {
  if (!(await recruitTableExists())) return buildFilterOptions(loadFromFixture())

  const pool = getRedshiftPool()
  const [sedes, sources, forms, fechas] = await Promise.all([
    pool.query(`SELECT DISTINCT presencial_o_virtual AS v FROM ${SR}.dim_recruit_geography`),
    pool.query(`SELECT DISTINCT source AS v FROM ${SR}.dim_recruit_source WHERE source IS NOT NULL`),
    pool.query(`SELECT DISTINCT form_id AS v FROM ${SR}.dim_recruit_source`),
    // Fechas reales de Solar: donde hubo asistencia, con su volumen. Limitado a
    // 18 meses para que los atajos del header sean los relevantes.
    pool.query(
      `SELECT ${ASISTIO_SQL} AS d, COUNT(*) AS n
       FROM ${SR}.dim_recruit_timeline t
       WHERE ${ASISTIO_SQL} >= DATEADD(month, -18, CURRENT_DATE)
       GROUP BY 1 ORDER BY 1 DESC`,
    ),
  ])

  const parsed = sedes.rows.map((r: { v: string | null }) => parseSolarAcademySede(r.v))
  return {
    sedes: sortSedes([...new Set(parsed.map(p => p.sede))]),
    horarios: (['Diurno', 'Nocturno'] as SolarAcademyHorario[])
      .filter(h => parsed.some(p => p.horario === h)),
    sources: sources.rows.map((r: { v: string }) => r.v).sort((a, b) => a.localeCompare(b, 'es')),
    formularios: [...new Set(forms.rows.map((r: { v: string | null }) => formLabel(r.v)))]
      .sort((a, b) => a.localeCompare(b, 'es')),
    solarDates: fechas.rows.map((r: { d: unknown; n: string }) => ({ date: toIso(r.d), asistieron: Number(r.n) })),
  }
}

function mapRow(r: Record<string, unknown>): RecruitRow {
  const { sede, horario } = parseSolarAcademySede((r.presencial_o_virtual as string) ?? null)
  const stages = {} as Record<StageKey, string | null>
  for (const k of STAGE_KEYS) {
    const v = r[STAGE_COLUMNS[k]]
    stages[k] = v ? toIso(v) : null
  }
  return {
    recruitmentId: String(r.zoho_recruitment_id ?? ''),
    name: (r.sales_recruitment_name as string) || (r.nombre_completo as string) || '',
    source: ((r.source as string) ?? '').trim() || SOURCE_VACIO,
    sede, horario,
    mentor: ((r.mentor_nombre as string) ?? '').trim() || null,
    formulario: formLabel((r.form_id as string) ?? null),
    salesTeamCreatedDate: r.sales_team_created_date ? toIso(r.sales_team_created_date) : null,
    salesTeamMatchingId: r.sales_team_matching_id ? String(r.sales_team_matching_id) : null,
    stages,
  }
}

function maxDate(rows: RecruitRow[]): string | null {
  let max: string | null = null
  for (const r of rows) {
    for (const k of STAGE_KEYS) {
      const d = r.stages[k]
      if (d && (!max || d > max)) max = d
    }
  }
  return max
}

function toIso(v: unknown): string {
  if (v instanceof Date) {
    // Fecha de calendario: usar los componentes UTC para no correrla un día.
    return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}`
  }
  return String(v).slice(0, 10)
}

function pad(n: number): string { return String(n).padStart(2, '0') }

// ─── Fixture CSV (desarrollo) ────────────────────────────────────────────────

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
}

/** El export de Zoho usa "Aug 18, 2026". */
function parseZohoDate(s: string): string | null {
  const t = s.trim()
  if (!t) return null
  const m = /^([A-Za-z]{3})[a-z]*\s+(\d{1,2}),\s*(\d{4})$/.exec(t)
  if (m) {
    const mo = MONTHS[m[1].toLowerCase()]
    if (mo) return `${m[3]}-${pad(mo)}-${pad(Number(m[2]))}`
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10)
  return null
}

/** Parser de CSV mínimo: comillas dobles y comas dentro de campos. */
function parseCsv(text: string): string[][] {
  const out: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false

  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++ }
        else quoted = false
      } else cell += c
    } else if (c === '"') {
      quoted = true
    } else if (c === ',') {
      row.push(cell); cell = ''
    } else if (c === '\n') {
      row.push(cell); out.push(row); row = []; cell = ''
    } else if (c !== '\r') {
      cell += c
    }
  }
  if (cell || row.length) { row.push(cell); out.push(row) }
  return out
}

let _fixture: RecruitRow[] | null = null

function loadFromFixture(): RecruitRow[] {
  if (_fixture) return _fixture

  let text: string
  try {
    text = readFileSync(SEED_PATH, 'utf8')
  } catch {
    _fixture = []
    return _fixture
  }

  const table = parseCsv(text.replace(/^﻿/, ''))
  // El export trae un preámbulo (título, "Generated by…", "Record Count : N").
  const hi = table.findIndex(r => r[0]?.trim() === 'Sales Recruitment Name')
  if (hi === -1) { _fixture = []; return _fixture }

  const header = table[hi].map(h => h.trim())
  const idx = (name: string) => header.indexOf(name)
  const iName   = idx('Sales Recruitment Name')
  const iSource = idx('Source')
  const iMentor = idx('Mentor Asignado')
  const iST     = idx('Sales Team Created Date')
  const iSede   = idx('Presencial o Virtual')   // no viene en todos los exports

  const rows: RecruitRow[] = []
  for (let r = hi + 1; r < table.length; r++) {
    const cells = table[r]
    const name = (cells[iName] ?? '').trim()
    if (!name) continue

    const stages = {} as Record<StageKey, string | null>
    for (const k of STAGE_KEYS) {
      const i = idx(STAGE_CSV_HEADERS[k])
      stages[k] = i === -1 ? null : parseZohoDate(cells[i] ?? '')
    }

    const { sede, horario } = parseSolarAcademySede(iSede === -1 ? null : (cells[iSede] ?? null))
    const st = iST === -1 ? null : parseZohoDate(cells[iST] ?? '')

    rows.push({
      // El export no trae el record id; el nombre + índice sirve como llave local.
      recruitmentId: `fixture-${r}`,
      name,
      source: (cells[iSource] ?? '').trim() || SOURCE_VACIO,
      sede, horario,
      mentor: (cells[iMentor] ?? '').trim() || null,
      // El export CSV no trae form_id.
      formulario: formLabel(null),
      salesTeamCreatedDate: st,
      // El fixture no trae el ID del lookup, así que no hay outcomes de Sales Team.
      salesTeamMatchingId: null,
      stages,
    })
  }

  _fixture = rows
  return rows
}
