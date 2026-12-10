import { auth } from '@/auth'

// El tab de Comisiones no es por rol: es para personas puntuales. La lista vive
// en la env var COMISIONES_EMAILS (separada por comas) para no hardcodear correos.
function allowedEmails(): string[] {
  return (process.env.COMISIONES_EMAILS ?? '')
    .split(',')
    .map(s => s.trim().toLowerCase())
    .filter(Boolean)
}

export function canAccessComisiones(email: string | null | undefined): boolean {
  if (!email) return false
  return allowedEmails().includes(email.trim().toLowerCase())
}

/** true si la sesión actual puede ver Comisiones. Solo en el servidor. */
export async function sessionCanAccessComisiones(): Promise<boolean> {
  const session = await auth()
  return canAccessComisiones(session?.user?.email)
}
