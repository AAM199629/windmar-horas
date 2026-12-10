import { NextResponse } from 'next/server'
import { sessionCanAccessComisiones } from '@/lib/comisiones-access'
import { loadComisiones, mesAnterior, parseMes, type ReporteKey } from '@/lib/comisiones'
import { buildComisionesWorkbook, REPORTE_FILENAME } from '@/lib/comisiones-xlsx'

export const dynamic = 'force-dynamic'

const REPORTES: ReporteKey[] = ['asalariados', 'canales', 'graduados', 'todo']

// GET /api/comisiones/export?mes=YYYY-MM&reporte=asalariados|canales|graduados|todo
export async function GET(request: Request) {
  if (!(await sessionCanAccessComisiones())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const params = new URL(request.url).searchParams
  const rango = parseMes(params.get('mes') ?? mesAnterior())
  const reporte = (params.get('reporte') ?? 'todo') as ReporteKey
  if (!rango || !REPORTES.includes(reporte)) {
    return NextResponse.json({ error: 'Parámetros inválidos: mes=YYYY-MM, reporte=asalariados|canales|graduados|todo' }, { status: 400 })
  }

  try {
    const data = await loadComisiones(rango, reporte)
    const buf = await buildComisionesWorkbook(data, reporte)
    return new Response(buf, {
      headers: {
        'Content-Type':        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${REPORTE_FILENAME[reporte]}-${rango.mes}.xlsx"`,
        'Cache-Control':       'no-store',
      },
    })
  } catch (err) {
    console.error('[comisiones/export]', err)
    return NextResponse.json({ error: 'No se pudo generar el reporte' }, { status: 500 })
  }
}
