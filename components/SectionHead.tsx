'use client'

// Encabezado de tarjeta del dashboard blanco: eyebrow + título Bebas + regla
// naranja, con un chip opcional a la derecha. Estaba duplicado en MallDashboard
// e IndepDashboard.

const EYEBROW: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.14em',
  color: '#1D429B',
  marginBottom: 4,
}

const SECTION_TITLE: React.CSSProperties = {
  fontFamily: "'Bebas Neue', sans-serif",
  fontSize: 30,
  lineHeight: 1,
  color: '#21274E',
  marginBottom: 8,
}

const ACCENT_RULE: React.CSSProperties = {
  width: 72,
  height: 3,
  borderRadius: 999,
  background: '#F89B24',
  boxShadow: '0 0 8px rgba(248,155,36,.5)',
  marginBottom: 20,
}

export const CARD_STYLE: React.CSSProperties = {
  background: '#FFFFFF',
  borderRadius: 24,
  boxShadow: '0 8px 24px rgba(33,39,78,.10)',
  padding: '28px 30px',
  fontFamily: "'Montserrat', sans-serif",
}

export default function SectionHead({ eyebrow, title, chip }: {
  eyebrow: string
  title: string
  chip?: string
}) {
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
      <div>
        <p style={EYEBROW}>{eyebrow}</p>
        <h3 style={SECTION_TITLE}>{title}</h3>
        <div style={ACCENT_RULE} />
      </div>
      {chip && (
        <div style={{
          background: '#F1F2F5',
          border: '1px solid #E4E5E9',
          borderRadius: 999,
          padding: '6px 14px',
          fontSize: 12,
          fontWeight: 600,
          color: '#4B4B4E',
          whiteSpace: 'nowrap',
          alignSelf: 'center',
          fontFamily: "'Montserrat', sans-serif",
        }}>
          {chip}
        </div>
      )}
    </div>
  )
}
