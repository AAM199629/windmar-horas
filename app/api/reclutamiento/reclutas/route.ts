import { NextRequest, NextResponse } from 'next/server'
import { requireRole } from '@/lib/api-auth'
import { getReclutasConMentor } from '@/lib/reclutamiento'

export const dynamic = 'force-dynamic'

// GET /api/reclutamiento/reclutas?from=YYYY-MM-DD&to=YYYY-MM-DD
//
// Vista "Por recluta" de la sección de Mentores. Tiene sus propios filtros y a
// propósito NO recibe los del dashboard (sede, horario, source, Solar): el
// rango es de asistencia al Career Opportunity. Mentor, región y ventas se
// filtran en el cliente sobre esta lista.
const ISO = /^\d{4}-\d{2}-\d{2}$/

export async function GET(req: NextRequest) {
  const denied = await requireRole(['admin', 'supervisor'])
  if (denied) return denied

  const q = req.nextUrl.searchParams
  const from = q.get('from') ?? ''
  const to = q.get('to') ?? ''
  if (!ISO.test(from) || !ISO.test(to) || from > to) {
    return NextResponse.json({ error: 'from y to deben ser fechas YYYY-MM-DD con from <= to' }, { status: 400 })
  }

  try {
    return NextResponse.json(await getReclutasConMentor(from, to))
  } catch (err) {
    console.error('[reclutamiento] reclutas falló:', err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
