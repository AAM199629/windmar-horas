// Excel de los reportes de comisiones. Un builder por pestaña que escribe en un
// Workbook dado, para armar el archivo individual o el combinado con el mismo código.
// Estilo: el mismo del export de Asalariados (título navy, header navy, totales gris).

import ExcelJS from 'exceljs'
import {
  CANAL_COMISION_LABEL,
  type ComisionesData, type DealComision, type GraduadoComision, type MesRango,
  type ReporteAsalariados, type ReporteCanales, type ReporteGraduados, type ReporteKey,
} from './comisiones'

const NAVY  = 'FF0D1654'
const WHITE = 'FFFFFFFF'
const GRAY  = 'FFD9D9D9'
const BAND  = 'FFE8ECF5'
const NOTE  = 'FF5B6478'

type Val = string | number | null | { text: string; hyperlink: string }

interface Col { header: string; width: number; align?: 'left' | 'center' | 'right'; numFmt?: string }

const MONEY = '"$"#,##0.00'
const KW    = '0.00'

function border(): Partial<ExcelJS.Borders> {
  const s = { style: 'thin' as const, color: { argb: 'FFBFC5D2' } }
  return { top: s, left: s, bottom: s, right: s }
}

function link(url: string | null): Val {
  return url ? { text: 'Abrir en Zoho', hyperlink: url } : ''
}

class Sheet {
  ws: ExcelJS.Worksheet
  cols: Col[]

  constructor(wb: ExcelJS.Workbook, name: string, cols: Col[]) {
    this.ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 0 }] })
    this.cols = cols
    this.ws.columns = cols.map(c => ({ width: c.width }))
  }

  get n() { return this.cols.length }

  private merged(text: string, opts: { fill?: string; color?: string; bold?: boolean; size?: number; height?: number; italic?: boolean }) {
    const row = this.ws.addRow([text])
    this.ws.mergeCells(row.number, 1, row.number, this.n)
    row.height = opts.height ?? 18
    const c = row.getCell(1)
    if (opts.fill) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: opts.fill } }
    c.font = { bold: opts.bold, italic: opts.italic, size: opts.size ?? 10, color: { argb: opts.color ?? NAVY } }
    c.alignment = { horizontal: 'left', vertical: 'middle', indent: 1, wrapText: true }
    return row
  }

  title(text: string) {
    const r = this.merged(text, { fill: NAVY, color: WHITE, bold: true, size: 13, height: 28 })
    r.getCell(1).alignment = { horizontal: 'center', vertical: 'middle' }
  }

  note(text: string) { this.merged(text, { color: NOTE, italic: true, size: 9, height: 30 }) }
  band(text: string) { this.merged(text, { fill: BAND, bold: true }) }
  blank() { this.ws.addRow([]) }

  header(labels = this.cols.map(c => c.header)) {
    const row = this.ws.addRow(labels)
    row.height = 30
    row.eachCell((cell, i) => {
      cell.font = { bold: true, color: { argb: WHITE } }
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } }
      cell.alignment = { horizontal: this.cols[i - 1]?.align ?? 'left', vertical: 'middle', wrapText: true }
      cell.border = border()
    })
  }

  row(values: Val[], opts: { total?: boolean } = {}) {
    const row = this.ws.addRow(values)
    row.height = 18
    for (let i = 1; i <= this.n; i++) {
      const cell = row.getCell(i)
      const col = this.cols[i - 1]
      cell.border = border()
      cell.alignment = { horizontal: col.align ?? 'left', vertical: 'middle' }
      if (col.numFmt && typeof cell.value === 'number') cell.numFmt = col.numFmt
      if (cell.value && typeof cell.value === 'object' && 'hyperlink' in cell.value) {
        cell.font = { color: { argb: 'FF2E6BC4' }, underline: true }
      }
      if (opts.total) {
        cell.font = { bold: true }
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: GRAY } }
      }
    }
  }
}

const sum = (xs: (number | null)[]) => Math.round(xs.reduce<number>((s, x) => s + (x ?? 0), 0) * 100) / 100
const fmtFecha = (iso: string | null) => (iso ? `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}` : '')

// ── Asalariados ───────────────────────────────────────────────────────────

function sheetAsalariados(wb: ExcelJS.Workbook, rango: MesRango, rep: ReporteAsalariados) {
  const s = new Sheet(wb, 'Asalariados', [
    { header: 'VENDEDOR',          width: 34 },
    { header: 'INICIO PROGRAMA',   width: 14, align: 'center' },
    { header: 'FIN PROGRAMA',      width: 14, align: 'center' },
    { header: 'FECHA CIERRE',      width: 13, align: 'center' },
    { header: 'DEAL',              width: 30 },
    { header: 'PRODUCTO',          width: 20 },
    { header: 'MONTO',             width: 14, align: 'right', numFmt: MONEY },
    { header: 'KW',                width: 9,  align: 'center', numFmt: KW },
    { header: 'BATERÍAS',          width: 10, align: 'center' },
    { header: 'ZOHO',              width: 15, align: 'center' },
  ])
  s.title(`VENTAS DE ASALARIADOS — ${rango.label.toUpperCase()}`)
  s.note(
    'Ventas propias (el asalariado es el rep del deal), sin On Hold ni canceladas, todos los productos excepto Service, ' +
    'por fecha de cierre. Solo cuentan las ventas cerradas dentro del periodo del vendedor en el programa: ' +
    'quien entró en el mes no arrastra ventas previas y quien salió conserva las que hizo como asalariado.',
  )
  s.blank()

  // Resumen por vendedor
  s.band(`RESUMEN — ${rep.porVendedor.length} vendedores, ${rep.total} ventas`)
  s.header(['VENDEDOR', 'INICIO PROGRAMA', 'FIN PROGRAMA', 'VENTAS', '', '', 'MONTO', 'KW', 'BATERÍAS', ''])
  for (const r of rep.porVendedor) {
    s.row([
      r.periodo.nombre, fmtFecha(r.periodo.inicio), r.periodo.fin ? fmtFecha(r.periodo.fin) : 'Activo',
      r.ventas.length, '', '',
      sum(r.ventas.map(v => v.monto)), sum(r.ventas.map(v => v.kw)), sum(r.ventas.map(v => v.baterias)), '',
    ])
  }
  const todas = rep.porVendedor.flatMap(r => r.ventas)
  s.row(['TOTAL', '', '', rep.total, '', '', sum(todas.map(v => v.monto)), sum(todas.map(v => v.kw)), sum(todas.map(v => v.baterias)), ''], { total: true })
  s.blank()

  // Detalle
  s.band('DETALLE DE VENTAS')
  s.header()
  for (const r of rep.porVendedor) {
    for (const v of r.ventas) {
      s.row([
        r.periodo.nombre, fmtFecha(r.periodo.inicio), r.periodo.fin ? fmtFecha(r.periodo.fin) : 'Activo',
        fmtFecha(v.closingDate), v.dealName ?? v.dealId, v.pipeline ?? '',
        v.monto, v.kw, v.baterias, link(v.linkCrm),
      ])
    }
  }
}

// ── Canales full commission ──────────────────────────────────────────────

function sheetCanales(wb: ExcelJS.Workbook, rango: MesRango, rep: ReporteCanales) {
  const s = new Sheet(wb, 'Canales Full Commission', [
    { header: 'CANAL',          width: 20 },
    { header: 'LUGAR',          width: 32 },
    { header: 'VENDEDOR',       width: 32 },
    { header: 'FECHA CIERRE',   width: 13, align: 'center' },
    { header: 'DEAL',           width: 30 },
    { header: 'PRODUCTO',       width: 20 },
    { header: 'MONTO',          width: 14, align: 'right', numFmt: MONEY },
    { header: 'KW',             width: 9,  align: 'center', numFmt: KW },
    { header: 'BATERÍAS',       width: 10, align: 'center' },
    { header: 'FUENTE DEL CANAL', width: 15, align: 'center' },
    { header: 'ZOHO',           width: 15, align: 'center' },
  ])
  s.title(`VENTAS FULL COMMISSION POR CANAL — ${rango.label.toUpperCase()}`)
  s.note(
    'Canal según el Channel Info del lead del deal (Centro Comercial = Booth Malls, Home Depot, Vans = Cambaceo, ' +
    'Supermercados/Ferreterías/Eventos Especiales/Gasolineras = Booth Independiente). Si el deal no tiene Channel Info ' +
    'se usa el booth o el lead source (columna Fuente del Canal). Full commission = el vendedor no estaba en el programa ' +
    'de asalariados en la fecha de cierre. Sin On Hold ni canceladas, sin Service.',
  )
  s.blank()

  s.band(`RESUMEN — ${rep.total} ventas`)
  s.header(['CANAL', '', 'VENDEDORES', 'VENTAS', '', '', 'MONTO', 'KW', 'BATERÍAS', '', ''])
  for (const c of rep.porCanal) {
    s.row([
      CANAL_COMISION_LABEL[c.canal], '', new Set(c.ventas.map(v => v.email)).size, c.ventas.length, '', '',
      sum(c.ventas.map(v => v.monto)), sum(c.ventas.map(v => v.kw)), sum(c.ventas.map(v => v.baterias)), '', '',
    ])
  }
  const todas = rep.porCanal.flatMap(c => c.ventas)
  s.row(['TOTAL', '', new Set(todas.map(v => v.email)).size, rep.total, '', '', sum(todas.map(v => v.monto)), sum(todas.map(v => v.kw)), sum(todas.map(v => v.baterias)), '', ''], { total: true })

  for (const c of rep.porCanal) {
    s.blank()
    s.band(`${CANAL_COMISION_LABEL[c.canal].toUpperCase()} — ${c.ventas.length} ventas`)
    if (c.ventas.length === 0) continue
    s.header()
    for (const v of c.ventas) s.row(dealCanalRow(v))
  }
}

function dealCanalRow(v: DealComision): Val[] {
  return [
    v.canal ? CANAL_COMISION_LABEL[v.canal] : '', v.lugar ?? '', v.vendedor,
    fmtFecha(v.closingDate), v.dealName ?? v.dealId, v.pipeline ?? '',
    v.monto, v.kw, v.baterias, v.fuenteCanal ?? '', link(v.linkCrm),
  ]
}

// ── Graduados ────────────────────────────────────────────────────────────

function sheetGraduados(wb: ExcelJS.Workbook, rango: MesRango, rep: ReporteGraduados) {
  const s = new Sheet(wb, 'Graduados', [
    { header: 'VENDEDOR',             width: 34 },
    { header: 'MENTOR',               width: 30 },
    { header: 'SEDE',                 width: 18 },
    { header: 'FECHA SOLAR',          width: 13, align: 'center' },
    { header: 'FECHA GRADUACIÓN (4 PUNTOS)', width: 16, align: 'center' },
    { header: 'DÍAS DESDE SOLAR',     width: 11, align: 'center' },
    { header: 'CONSULTOR START DATE', width: 14, align: 'center' },
    { header: 'VETERANO (PTS PREVIOS)', width: 12, align: 'center' },
    { header: 'DEAL QUE LLEGÓ A 4 PTS', width: 30 },
    { header: 'ZOHO',                 width: 15, align: 'center' },
  ])
  s.title(`GRADUADOS — ${rango.label.toUpperCase()}`)
  s.note(
    'Graduado = llegó a 4 puntos de venta contando desde su Solar Academy, y la venta con la que llegó cerró en el mes. ' +
    'Puntos: hasta 2026, Water y PPS = 0.5 y lo demás = 1; desde 2027, venta de $10,000 o más = 1 y menor = 0.5. Service no cuenta. ' +
    'Veterano = ya tenía 4+ puntos antes del Solar (volvió como trainee): cuenta solo si su Consultor Start Date ' +
    'es posterior a su Solar. Los que no cumplen se listan al final para revisión.',
  )
  s.blank()
  s.band(`GRADUADOS DEL MES — ${rep.cuentan.length}`)
  s.header()
  for (const g of rep.cuentan) s.row(gradRow(g))
  s.row([`TOTAL: ${rep.cuentan.length} graduados`, '', '', '', '', '', '', '', '', ''], { total: true })

  if (rep.noCuentan.length) {
    s.blank()
    s.band(`NO CUENTAN — veteranos sin promoción a Consultor posterior al Solar (${rep.noCuentan.length})`)
    s.header()
    for (const g of rep.noCuentan) s.row(gradRow(g))
  }
}

function gradRow(g: GraduadoComision): Val[] {
  const cuarta = g.ventas[g.ventas.length - 1]
  return [
    g.nombre, g.mentor ?? '', g.sede ?? '', fmtFecha(g.solar), fmtFecha(g.graduacion), g.diasDesdeSolar,
    fmtFecha(g.promocionZoho), g.veterano ? `Sí (${g.ventasPrevias})` : 'No',
    cuarta?.dealId ?? '', link(cuarta?.linkCrm ?? null),
  ]
}

// ── Libro ────────────────────────────────────────────────────────────────

export async function buildComisionesWorkbook(data: ComisionesData, reporte: ReporteKey): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Windmar Horas'
  wb.created = new Date()
  if (data.asalariados && (reporte === 'asalariados' || reporte === 'todo')) sheetAsalariados(wb, data.rango, data.asalariados)
  if (data.canales     && (reporte === 'canales'     || reporte === 'todo')) sheetCanales(wb, data.rango, data.canales)
  if (data.graduados   && (reporte === 'graduados'   || reporte === 'todo')) sheetGraduados(wb, data.rango, data.graduados)
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer
}

export const REPORTE_FILENAME: Record<ReporteKey, string> = {
  asalariados: 'Ventas-Asalariados',
  canales:     'Ventas-Canales-Full-Commission',
  graduados:   'Graduados',
  todo:        'Comisiones',
}
