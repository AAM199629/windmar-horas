import type { Metadata } from 'next'
import './globals.css'
import Navbar from '@/components/Navbar'
import Providers from '@/components/Providers'
import { sessionCanAccessComisiones } from '@/lib/comisiones-access'

export const metadata: Metadata = {
  title: 'Windmar Horas',
  description: 'Dashboard de horas y turnos — Windmar Energy',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // El tab de Comisiones es por persona (env var del servidor), no por rol: el
  // Navbar es cliente y no puede leerla, así que se decide aquí.
  const showComisiones = await sessionCanAccessComisiones()
  return (
    <html lang="es" className="h-full">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Montserrat:ital,wght@0,400;0,500;0,600;0,700;0,800;0,900;1,400;1,500;1,600;1,700&family=Barlow+Condensed:wght@400;600;700;800;900&family=Barlow:wght@400;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-full bg-[#F4F6FB] text-[#0D1654]">
        <Providers>
          <Navbar showComisiones={showComisiones} />
          <main className="px-4 py-6">{children}</main>
        </Providers>
      </body>
    </html>
  )
}
