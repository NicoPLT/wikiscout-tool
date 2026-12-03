import { jsPDF } from 'jspdf'
import { autoTable, type CellHookData } from 'jspdf-autotable'
import type { PlayerRow } from '../types/player'
import { getRatingColor } from './ratingScale'
import { formatCurrency, formatPct } from './format'
import logoUrl from '../assets/logo-mark.png?url'
import montserratRegularUrl from '../assets/fonts/Montserrat-Regular.ttf?url'
import montserratBoldUrl from '../assets/fonts/Montserrat-Bold.ttf?url'

const FONT = 'Montserrat'

async function fetchAsBase64(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Risorsa non caricata: ${url}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

async function fetchAsDataUrl(url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Risorsa non caricata: ${url}`)
  const blob = await response.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

// Palette presa da agGridTheme.ts e index.css, per restare sulla stessa identita' della tabella.
const COLOR = {
  page: '#181818',
  surface: '#1f1f1f',
  border: '#2c2c2c',
  text: '#ffffff',
  secondary: '#a3a3a3',
  muted: '#707070',
  accent: '#6bec68',
  danger: '#f87171',
} as const

type Rgb = [number, number, number]

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '')
  return [
    parseInt(clean.substring(0, 2), 16),
    parseInt(clean.substring(2, 4), 16),
    parseInt(clean.substring(4, 6), 16),
  ]
}

/** Miscela un colore con lo sfondo: equivale all'alpha di hexToRgba, ma resta opaco nel PDF. */
function mix(hex: string, alpha: number, background: string = COLOR.surface): Rgb {
  const [r, g, b] = hexToRgb(hex)
  const [br, bg, bb] = hexToRgb(background)
  return [
    Math.round(r * alpha + br * (1 - alpha)),
    Math.round(g * alpha + bg * (1 - alpha)),
    Math.round(b * alpha + bb * (1 - alpha)),
  ]
}

const MARGIN_X = 12
const TITLE_BLOCK = 34

const COLUMNS = [
  { header: 'Giocatore', key: 'name', width: 41 },
  { header: 'Squadra', key: 'team', width: 31 },
  { header: 'Campionato', key: 'league', width: 26 },
  { header: 'Ruolo', key: 'position', width: 20 },
  { header: 'Età', key: 'age', width: 12 },
  { header: 'Valore di mercato', key: 'value', width: 30 },
  { header: 'G / A ultime 5', key: 'last5', width: 18 },
  { header: 'G / A stagione', key: 'season', width: 18 },
  { header: 'Presenze / min', key: 'apps', width: 20 },
  { header: 'Rating', key: 'rating', width: 16 },
  { header: 'xG / xA', key: 'xg', width: 18 },
  { header: 'Tag', key: 'tag', width: 23 },
] as const

type ColumnKey = (typeof COLUMNS)[number]['key']

function formatXg(row: PlayerRow): string {
  if (!row.is_xg_covered) return 'N/D'
  return `${(row.xg_season ?? 0).toFixed(1)} / ${(row.xa_season ?? 0).toFixed(1)}`
}

/** Stesso ordine iniziale della tabella: valore di mercato decrescente, valori mancanti in fondo. */
function sortByMarketValue(rows: PlayerRow[]): PlayerRow[] {
  return [...rows].sort((a, b) => {
    const av = a.market_value_eur
    const bv = b.market_value_eur
    if (av === null || av === undefined) return bv === null || bv === undefined ? 0 : 1
    if (bv === null || bv === undefined) return -1
    return bv - av
  })
}

export async function exportWatchlistPdf(input: PlayerRow[]): Promise<void> {
  const rows = sortByMarketValue(input)
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const [regular, bold, logo] = await Promise.all([
    fetchAsBase64(montserratRegularUrl),
    fetchAsBase64(montserratBoldUrl),
    fetchAsDataUrl(logoUrl),
  ])
  doc.addFileToVFS('Montserrat-Regular.ttf', regular)
  doc.addFont('Montserrat-Regular.ttf', FONT, 'normal')
  doc.addFileToVFS('Montserrat-Bold.ttf', bold)
  doc.addFont('Montserrat-Bold.ttf', FONT, 'bold')
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const exportedAt = new Date()
  const exportedLabel = exportedAt.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' })

  const body = rows.map((row) => {
    const change = row.market_value_change_pct
    const value = formatCurrency(row.market_value_eur)
    const changeText = change !== null && change !== undefined && change !== 0 ? ` ${formatPct(change)}` : ''
    const cells: Record<ColumnKey, string> = {
      name: row.full_name,
      team: row.current_team ?? 'N/D',
      league: row.league ?? 'N/D',
      position: row.position ?? 'N/D',
      age: row.age === null || row.age === undefined ? 'N/D' : String(row.age),
      value: `${value}${changeText}`,
      last5: `${row.goals_last5} / ${row.assists_last5}`,
      season: `${row.goals_season} / ${row.assists_season}`,
      apps: `${row.appearances_season} / ${row.minutes_season}'`,
      rating: row.rating_avg === null || row.rating_avg === undefined ? 'N/D' : row.rating_avg.toFixed(1),
      xg: formatXg(row),
      tag: row.tag?.name ?? 'Nessun tag',
    }
    return COLUMNS.map((column) => cells[column.key])
  })

  const columnIndex = (key: ColumnKey) => COLUMNS.findIndex((column) => column.key === key)
  const valueIdx = columnIndex('value')
  const ratingIdx = columnIndex('rating')
  const tagIdx = columnIndex('tag')

  const drawChrome = (pageNumber: number) => {
    // Sfondo scuro su ogni pagina, come la tabella in dashboard.
    doc.setFillColor(...hexToRgb(COLOR.page))
    doc.rect(0, 0, pageWidth, pageHeight, 'F')

    if (pageNumber === 1) {
      doc.addImage(logo, 'PNG', MARGIN_X, 9, 18, 18)
      doc.setTextColor(...hexToRgb(COLOR.text))
      doc.setFont(FONT, 'bold')
      doc.setFontSize(20)
      doc.text('Watchlist', MARGIN_X + 22, 18)
      doc.setFont(FONT, 'normal')
      doc.setFontSize(9)
      doc.setTextColor(...hexToRgb(COLOR.secondary))
      doc.text(`WikiScout · ${rows.length} giocatori seguiti · esportato il ${exportedLabel}`, MARGIN_X + 22, 24)
    } else {
      doc.addImage(logo, 'PNG', MARGIN_X, 6, 8, 8)
      doc.setFont(FONT, 'normal')
      doc.setFontSize(8)
      doc.setTextColor(...hexToRgb(COLOR.muted))
      doc.text('WikiScout · Watchlist', MARGIN_X + 10, 11)
    }

    doc.setFont(FONT, 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...hexToRgb(COLOR.muted))
    doc.text(`Pagina ${pageNumber}`, pageWidth - MARGIN_X, pageHeight - 7, { align: 'right' })
  }

  autoTable(doc, {
    head: [COLUMNS.map((column) => column.header)],
    body,
    startY: TITLE_BLOCK,
    margin: { left: MARGIN_X, right: MARGIN_X, top: 20, bottom: 14 },
    tableWidth: pageWidth - MARGIN_X * 2,
    columnStyles: Object.fromEntries(
      COLUMNS.map((column, index) => [index, { cellWidth: column.width }]),
    ),
    theme: 'plain',
    styles: {
      font: FONT,
      fontSize: 8,
      cellPadding: { top: 2.2, bottom: 2.2, left: 2, right: 2 },
      textColor: hexToRgb(COLOR.text),
      fillColor: hexToRgb(COLOR.page),
      lineColor: hexToRgb(COLOR.border),
      lineWidth: { bottom: 0.2 },
      valign: 'middle',
      overflow: 'ellipsize',
    },
    headStyles: {
      fillColor: hexToRgb(COLOR.surface),
      textColor: hexToRgb(COLOR.secondary),
      fontStyle: 'bold',
      fontSize: 7,
      overflow: 'linebreak',
      lineWidth: { bottom: 0.4 },
      lineColor: hexToRgb(COLOR.accent),
    },
    willDrawPage: (data) => {
      drawChrome(data.pageNumber)
    },
    didParseCell: (data: CellHookData) => {
      if (data.section !== 'body') return
      const row = rows[data.row.index]
      if (!row) return

      // Riga con tag: sfondo leggero nel colore del tag, come getRowStyle nella tabella.
      if (row.tag) {
        data.cell.styles.fillColor = mix(row.tag.color, 0.07, COLOR.page)
      }

      // Valore di mercato: variazione in verde o rosso come nella tabella.
      if (data.column.index === valueIdx && row.market_value_change_pct) {
        data.cell.styles.textColor = hexToRgb(row.market_value_change_pct > 0 ? COLOR.accent : COLOR.danger)
      }

      // Rating: badge con lo stesso colore della scala della tabella.
      if (data.column.index === ratingIdx && row.rating_avg !== null && row.rating_avg !== undefined) {
        const color = getRatingColor(row.rating_avg)
        data.cell.styles.fillColor = mix(color, 0.18, COLOR.page)
        data.cell.styles.textColor = hexToRgb(color)
        data.cell.styles.fontStyle = 'bold'
      }

      // Tag: badge nel colore del tag.
      if (row.tag && data.column.index === tagIdx) {
        data.cell.styles.fillColor = mix(row.tag.color, 0.2, COLOR.page)
        data.cell.styles.textColor = hexToRgb(row.tag.color)
        data.cell.styles.fontStyle = 'bold'
      }
    },
    didDrawCell: (data: CellHookData) => {
      // Barra colorata sul bordo sinistro della riga taggata, come nella tabella.
      if (data.section !== 'body' || data.column.index !== 0) return
      const row = rows[data.row.index]
      if (!row?.tag) return
      doc.setFillColor(...hexToRgb(row.tag.color))
      doc.rect(data.cell.x, data.cell.y, 0.9, data.cell.height, 'F')
    },
  })

  const today = exportedAt.toISOString().slice(0, 10)
  doc.save(`wikiscout-watchlist-${today}.pdf`)
}
