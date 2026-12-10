import { NextResponse } from 'next/server'
import { sessionCanAccessComisiones } from '@/lib/comisiones-access'
import { CANAL_COMISION_LABEL, loadComisiones, mesAnterior, parseMes } from '@/lib/comisiones'

export const dynamic = 'force-dynamic'

// Conteos del mes para la vista previa de la página de Comisiones.
export async function GET(request: Request) {
  if (!(await sessionCanAccessComisiones())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const rango = parseMes(new URL(request.url).searchParams.get('mes') ?? mesAnterior())
  if (!rango) return NextResponse.json({ error: 'mes=YYYY-MM' }, { status: 400 })

  try {
    const { asalariados, canales, graduados } = await loadComisiones(rango, 'todo')
    return NextResponse.json({
      mes: rango.mes,
      label: rango.label,
      asalariados: {
        ventas: asalariados!.total,
        vendedores: asalariados!.porVendedor.length,
        excluidasPorPeriodo: asalariados!.fueraDePeriodo.filter(v =>
          (v.periodo.inicio >= rango.from && v.periodo.inicio <= rango.to) ||
          (v.periodo.fin !== null && v.periodo.fin >= rango.from && v.periodo.fin <= rango.to)).length,
      },
      canales: {
        ventas: canales!.total,
        porCanal: canales!.porCanal.map(c => ({ canal: CANAL_COMISION_LABEL[c.canal], ventas: c.ventas.length })),
      },
      graduados: {
        cuentan: graduados!.cuentan.length,
        veteranosQueCuentan: graduados!.cuentan.filter(g => g.veterano).length,
        noCuentan: graduados!.noCuentan.length,
      },
    })
  } catch (err) {
    console.error('[comisiones/resumen]', err)
    return NextResponse.json({ error: 'No se pudo cargar el resumen' }, { status: 500 })
  }
}
