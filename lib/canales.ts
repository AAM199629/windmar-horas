// ── Taxonomía de canales desde Channel Info ────────────────────────────────
//
// `dwh.dim_channel_info` es la dimensión de puntos de venta de Zoho. Cada lead
// llega atado a una fila de esa tabla vía `dim_lead_source.channel_info`
// (= `dim_channel_info.zoho_channel_id`). `tipo_de_evento` es la taxonomía de
// canal ya hecha; este módulo la traduce a las etiquetas que usa la UI.
//
// Módulo PURO: sin SQL ni React, lo importan tanto las queries del servidor
// como los componentes cliente.

export type CanalKey =
  | 'home-depot'
  | 'centro-comercial'
  | 'supermercados'
  | 'ferreterias'
  | 'eventos'
  | 'gasolineras'
  | 'cambaceo'
  | 'oficinas'

export interface CanalSpec {
  key:   CanalKey
  label: string
  tipos: string[]   // valores de dim_channel_info.tipo_de_evento
  color: string
}

export const CANALES: CanalSpec[] = [
  { key: 'home-depot',       label: 'Home Depot',          tipos: ['Home Depot'],            color: '#3D6BFF' },
  { key: 'centro-comercial', label: 'Centros Comerciales', tipos: ['Centro Comercial'],      color: '#22C7E6' },
  { key: 'supermercados',    label: 'Supermercados',       tipos: ['Supermercados'],         color: '#1FD79B' },
  { key: 'ferreterias',      label: 'Ferreterías',         tipos: ['Ferreterias'],           color: '#FB9F3A' },
  { key: 'eventos',          label: 'Eventos',             tipos: ['Eventos Especiales'],    color: '#9B6BFF' },
  { key: 'gasolineras',      label: 'Gasolineras',         tipos: ['Estacion de Gasolina'],  color: '#FF5D6C' },
  { key: 'cambaceo',         label: 'Cambaceo',            tipos: ['Vans'],                  color: '#A4D932' },
  { key: 'oficinas',         label: 'Oficinas',            tipos: ['Oficinas'],              color: '#34B3F1' },
]

/** Los tipo_de_evento que la query de leads trae (puntos de venta físicos + vans). */
export const CANAL_TIPOS: string[] = CANALES.flatMap(c => c.tipos)

const CANAL_BY_TIPO = new Map<string, CanalKey>(
  CANALES.flatMap(c => c.tipos.map(t => [t, c.key] as [string, CanalKey])),
)

export const CANAL_BY_KEY = new Map<CanalKey, CanalSpec>(CANALES.map(c => [c.key, c]))

export function canalOf(tipo: string | null | undefined): CanalKey | null {
  if (!tipo) return null
  return CANAL_BY_TIPO.get(tipo) ?? null
}

export function canalLabel(key: CanalKey): string {
  return CANAL_BY_KEY.get(key)?.label ?? key
}

// ── Canonicalización de nombres ────────────────────────────────────────────
//
// Channel Info y `dim_operations_details.booth` (el lado de deals) nombran dos
// tiendas distinto. Verificado 1-a-1: dim_channel_info tiene 10 filas Home Depot
// y los deals 10 booths Home Depot. La equivalencia Arecibo↔Hatillo se confirmó
// por vendedor (Yiviana Cruz Marrero: deals en Hatillo, leads con CI Arecibo).

export const CHANNEL_INFO_ALIASES: Record<string, string> = {
  'Home Depot - Plaza Escorial': 'Home Depot - Escorial',
  'Home Depot - Arecibo':        'Home Depot - Hatillo',
}

/** Nombres de Channel Info que no identifican un lugar y no deben concatenar pueblo. */
const NOMBRE_GENERICO = new Set(['eventos especiales', 'supermercados', 'null', ''])

/**
 * Construye el nombre canónico del lugar a partir de la fila de Channel Info.
 *
 *  • Home Depot / Centro Comercial ya traen la tienda en el nombre → se usa tal cual.
 *    (Home Depot además viene con pueblo NULL, así que no se puede depender de él.)
 *  • Supermercados / Ferreterías / Eventos traen la cadena ("Econo", "Supermax") y el
 *    pueblo aparte → se concatenan para distinguir los ~98 lugares entre sí.
 *  • `nombre_channel_info` puede venir NULL o con el literal 'null' → fallback al tipo.
 */
export function lugarCanonico(
  nombreChannelInfo: string | null,
  pueblo: string | null,
  tipo: string | null,
): string {
  const nombre = (nombreChannelInfo ?? '').trim()
  const town   = (pueblo ?? '').trim()
  const esGenerico = NOMBRE_GENERICO.has(nombre.toLowerCase())

  if (esGenerico) {
    const base = tipo?.trim() || 'Sin clasificar'
    return town ? `${base} — ${town}` : base
  }

  const canon = CHANNEL_INFO_ALIASES[nombre] ?? nombre
  const canal = canalOf(tipo)

  // Los canales cuyo nombre ya es único por sí solo no llevan pueblo.
  if (canal === 'home-depot' || canal === 'centro-comercial' || canal === 'cambaceo') return canon

  return town ? `${canon} - ${town}` : canon
}

/** Etiqueta de display: 'Home Depot - Ponce' → 'Home Depot · Ponce', 'Malls - X' → 'X'. */
export function lugarLabel(lugar: string): string {
  return lugar
    .replace('Malls - ', '')
    .replace('Home Depot - ', 'Home Depot · ')
}

// ── Cambaceo: coordinador → región ─────────────────────────────────────────
//
// En `tipo_de_evento = 'Vans'` el nombre de Channel Info es el nombre del
// coordinador de canvaseo. Fuente única de verdad del roster: este mapa lo
// consume también COORDS en lib/coordinadores.ts.

export type Region = 'Mayagüez' | 'Ponce' | 'San Juan' | 'Hatillo'

export const COORD_REGIONS: Record<string, Region> = {
  'Roberto Luis Irizarry Alicea':     'Mayagüez',
  'Javier Andres Larregoity':         'Mayagüez',
  'Javier Alberto Gonzalez Acevedo':  'Ponce',
  'Orlando Pena Ayala':               'Ponce',
  'Abdiel Edmundo Oliveras Rivera':   'San Juan',
  'Christian Ariel Gonzalez Jimenez': 'San Juan',
  'Nashualiz Marquez Febres':         'San Juan',
  'Lorenzo Trinidad Adorno':          'Hatillo',
}

export const REGION_ORDER: Region[] = ['Mayagüez', 'Ponce', 'San Juan', 'Hatillo']

export const SIN_REGION = 'Sin región'

function fold(s: string): string {
  return (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
}

const REGION_BY_FOLDED = new Map(
  Object.entries(COORD_REGIONS).map(([canon, region]) => [fold(canon), region]),
)

/**
 * Región del coordinador de cambaceo. Devuelve null para entradas que no son
 * coordinadores (ej. "Cuenta Propia", "Oficina Roosevelt").
 */
export function regionOfCoordinador(nombre: string | null | undefined): Region | null {
  if (!nombre) return null
  return REGION_BY_FOLDED.get(fold(nombre)) ?? null
}
