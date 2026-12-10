// Read-only: valida los reportes de comisiones de un mes.
//   npx tsx --env-file=.env.local scripts/verify-comisiones.mts [YYYY-MM]
//
// Lo esperado:
//  • Ningún deal aparece en Asalariados y en Canales a la vez.
//  • Las ventas "fuera de periodo" son de gente que entró o salió en el mes.
//  • Graduados que cuentan = KPI de /reclutamiento + veteranos re-promovidos.
import { parseMes, mesAnterior, loadComisiones, CANAL_COMISION_LABEL } from '../lib/comisiones.ts'

const rango = parseMes(process.argv[2] ?? mesAnterior())!
console.log(`Mes: ${rango.label} (${rango.from} → ${rango.to})\n`)
const t0 = Date.now()
const data = await loadComisiones(rango, 'todo')
console.log(`Cargado en ${Date.now() - t0} ms\n`)

const a = data.asalariados!, c = data.canales!, g = data.graduados!

console.log(`── Asalariados: ${a.total} ventas, ${a.porVendedor.length} vendedores`)
for (const r of a.porVendedor.slice(0, 50))
  console.log(`  ${String(r.ventas.length).padStart(3)}  ${r.periodo.nombre}  [${r.periodo.inicio} → ${r.periodo.fin ?? 'abierto'}]`)
const cambioEnMes = a.fueraDePeriodo.filter(v =>
  (v.periodo.inicio >= rango.from && v.periodo.inicio <= rango.to) ||
  (v.periodo.fin !== null && v.periodo.fin >= rango.from && v.periodo.fin <= rango.to))
console.log(`\n  Fuera de periodo (excluidas): ${a.fueraDePeriodo.length}; de gente que entró/salió en el mes: ${cambioEnMes.length}`)
for (const v of cambioEnMes)
  console.log(`    ${v.closingDate}  ${v.vendedor}  [${v.periodo.inicio} → ${v.periodo.fin ?? 'abierto'}]  ${v.pipeline}`)
console.log(`  Sin fecha de salida y ya no Empleado (con ventas en el mes): ${a.sinFin.length}`)
for (const p of a.sinFin) console.log(`    ${p.nombre} (${p.rolActual}) inicio ${p.inicio}`)

console.log(`\n── Canales full commission: ${c.total}`)
for (const x of c.porCanal) {
  const fuentes = new Map<string, number>()
  for (const v of x.ventas) fuentes.set(v.fuenteCanal!, (fuentes.get(v.fuenteCanal!) ?? 0) + 1)
  console.log(`  ${CANAL_COMISION_LABEL[x.canal].padEnd(20)} ${String(x.ventas.length).padStart(4)}   ${[...fuentes].map(([k, n]) => `${k}: ${n}`).join(', ')}`)
}

const ids = new Set(a.porVendedor.flatMap(r => r.ventas.map(v => v.dealId)))
const dup = c.porCanal.flatMap(x => x.ventas).filter(v => ids.has(v.dealId))
console.log(`\n  Deals en ambos reportes: ${dup.length} ${dup.length ? '❌' : '✓'}`)

console.log(`\n── Graduados: ${g.cuentan.length} cuentan (${g.cuentan.filter(x => x.veterano).length} veteranos re-promovidos), ${g.noCuentan.length} no cuentan`)
for (const x of g.noCuentan)
  console.log(`  no cuenta: ${x.nombre}  solar ${x.solar}  promoción ${x.promocionZoho ?? '—'}  previas ${x.ventasPrevias}`)
process.exit(0)
