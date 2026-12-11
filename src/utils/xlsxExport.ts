import { strToU8, zipSync } from 'fflate'

/** 导出用的单个工作表 */
export interface XlsxSheet {
  /** 工作表名，Excel 限制 31 字符且不能含 : \ / ? * [ ] */
  name: string
  /** 每列宽度（Excel 字符数），缺省 14 */
  columns?: Array<{ width?: number }>
  /** 从第 1 行开始的二维数据，null / undefined 视为空单元格 */
  rows: Array<Array<string | number | null | undefined>>
  /** 合并单元格区域，如 ['A1:A3', 'C1:F1'] */
  merges?: string[]
  /** 需要冻结的表头行数，0 表示不冻结 */
  headerRowCount?: number
}

export interface XlsxExportOptions {
  fileName: string
  sheets: XlsxSheet[]
}

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

/** 0 起索引转列字母：0 → A，26 → AA */
export function columnLetter(index: number): string {
  let rest = index + 1
  let letter = ''
  while (rest > 0) {
    const mod = (rest - 1) % 26
    letter = String.fromCharCode(65 + mod) + letter
    rest = Math.floor((rest - 1) / 26)
  }
  return letter
}

function buildCellXml(rowIndex: number, columnIndex: number, value: string | number | null | undefined): string {
  const ref = `${columnLetter(columnIndex)}${rowIndex + 1}`
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${ref}"><v>${value}</v></c>`
  }
  return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(value))}</t></is></c>`
}

function buildSheetXml(sheet: XlsxSheet): string {
  const rows = sheet.rows
  const columnCount = Math.max(1, ...rows.map((row) => row.length))
  const headerRowCount = Math.max(0, Math.min(sheet.headerRowCount ?? 0, rows.length))

  const sheetData = rows
    .map((row, rowIndex) => {
      const cells = row.map((value, columnIndex) => buildCellXml(rowIndex, columnIndex, value)).join('')
      return `<row r="${rowIndex + 1}">${cells}</row>`
    })
    .join('')

  const dimensionRef = `A1:${columnLetter(columnCount - 1)}${Math.max(1, rows.length)}`
  const cols =
    sheet.columns && sheet.columns.length
      ? `<cols>${sheet.columns
          .map((column, index) => {
            const width = column.width ?? 14
            return `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`
          })
          .join('')}</cols>`
      : ''

  const freezePane = headerRowCount
    ? `<pane ySplit="${headerRowCount}" topLeftCell="A${headerRowCount + 1}" activePane="bottomLeft" state="frozen"/>`
    : ''

  const merges =
    sheet.merges && sheet.merges.length
      ? `<mergeCells count="${sheet.merges.length}">${sheet.merges
          .map((ref) => `<mergeCell ref="${ref}"/>`)
          .join('')}</mergeCells>`
      : ''

  return `${XML_HEADER}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="${dimensionRef}"/><sheetViews><sheetView workbookViewId="0">${freezePane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="16"/>${cols}<sheetData>${sheetData}</sheetData>${merges}</worksheet>`
}

const STYLES_XML = `${XML_HEADER}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="宋体"/></font><font><b/><sz val="11"/><name val="宋体"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="常规" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

function buildWorkbookXml(sheets: XlsxSheet[]): string {
  const sheetTags = sheets
    .map((sheet, index) => `<sheet name="${escapeXml(sheet.name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
    .join('')
  return `${XML_HEADER}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetTags}</sheets></workbook>`
}

function buildWorkbookRelsXml(sheets: XlsxSheet[]): string {
  const sheetRels = sheets
    .map(
      (_, index) =>
        `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`,
    )
    .join('')
  const styleId = sheets.length + 1
  return `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetRels}<Relationship Id="rId${styleId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
}

function buildContentTypesXml(sheets: XlsxSheet[]): string {
  const sheetOverrides = sheets
    .map(
      (_, index) =>
        `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('')
  return `${XML_HEADER}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${sheetOverrides}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`
}

const ROOT_RELS_XML = `${XML_HEADER}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`

/** 让出主线程一帧，避免长任务卡住 UI（导出时按钮 spinner 才能正常旋转） */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

/**
 * 用最小 XLSX 结构（无需第三方 Excel 库）打包并触发浏览器下载。
 *
 * 异步设计：逐个构建各 XML part，每构建一个就 yield 一帧，最后才同步 zipSync，
 * 避免一次性在主线程构建所有工作表 + 压缩造成长任务卡顿。
 *
 * ⚠️ 调用方契约（如 QueryPivot 导出按钮）：本函数返回 Promise，调用方应
 * `await downloadXlsx(...)`，并在等待期间维护一个 `exporting` 加载态（按钮 spinner /
 * 全屏 loading），finally 中复位；不要在未 await 的情况下立刻弹出成功提示。
 * 未来若改用 Worker（fflate ?worker）压缩，本函数签名无需变化。
 */
export async function downloadXlsx({ fileName, sheets }: XlsxExportOptions): Promise<void> {
  const files: Record<string, Uint8Array> = {}

  files['[Content_Types].xml'] = strToU8(buildContentTypesXml(sheets))
  await yieldToEventLoop()
  files['_rels/.rels'] = strToU8(ROOT_RELS_XML)
  await yieldToEventLoop()
  files['xl/workbook.xml'] = strToU8(buildWorkbookXml(sheets))
  await yieldToEventLoop()
  files['xl/_rels/workbook.xml.rels'] = strToU8(buildWorkbookRelsXml(sheets))
  await yieldToEventLoop()
  files['xl/styles.xml'] = strToU8(STYLES_XML)
  await yieldToEventLoop()

  for (let index = 0; index < sheets.length; index++) {
    files[`xl/worksheets/sheet${index + 1}.xml`] = strToU8(buildSheetXml(sheets[index]))
    await yieldToEventLoop()
  }

  const zipped = zipSync(files, { level: 6 })
  const blob = new Blob([zipped as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
