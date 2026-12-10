import { redirect } from 'next/navigation'
import { sessionCanAccessComisiones } from '@/lib/comisiones-access'
import { mesAnterior } from '@/lib/comisiones'
import ComisionesClient from './ComisionesClient'

export const dynamic = 'force-dynamic'

export default async function ComisionesPage() {
  if (!(await sessionCanAccessComisiones())) redirect('/')
  return <ComisionesClient initMes={mesAnterior()} />
}
