'use strict'

const RetrievalFiles = (() => {
  const adapter = typeof module === 'undefined' ? Retrieval : require('./adapter')
  const expandedLimit = 64 * 1024 * 1024
  const rowLimit = 100000

  async function reader(format) {
    const path = 'vendor/' + format.toLowerCase() + '.js'
    if (typeof module !== 'undefined') return require('./' + path)
    const key = 'EvalRift' + format
    if (!globalThis[key]) {
      await new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = path
        script.onload = resolve
        script.onerror = () => reject(Error('无法加载本地 ' + format + ' 解析库，请检查项目文件。'))
        document.head.append(script)
      })
    }
    return globalThis[key]
  }

  function sheetRows(sheet, utils) {
    // Ignore formatted but unused ranges. Keep IDs stored as text or displayed with zero padding.
    const lines = new Map()
    for (const [key, cell] of Object.entries(sheet || {})) {
      if (key.startsWith('!') || cell.v == null || cell.v === '') continue
      if (cell.t === 'e') throw Error(key + ' 含 Excel 错误值')
      const { r, c } = utils.decode_cell(key)
      if (!lines.has(r)) lines.set(r, new Map())
      if (lines.size > rowLimit + 1) throw Error('每张工作表最多 10 万条数据')
      const padded = cell.t === 'n' && /^0\d+$/.test(cell.w)
      lines.get(r).set(c, padded ? cell.w : cell.v)
    }
    const [header, ...indices] = [...lines.keys()].sort((a, b) => a - b)
    if (!indices.length) throw Error('缺少表头或数据行')
    const fields = [...lines.get(header)].sort(([a], [b]) => a - b).map(([c, v]) => [c, String(v).trim()])
    const columns = new Map(fields)
    const names = new Set(fields.map(([, v]) => v))
    if (names.has('') || names.size !== fields.length || fields.some(([c], i) => c !== i + fields[0][0]))
      throw Error('首个非空行须为表头，列名不能为空或重复')
    return indices.map((i) => {
      const line = lines.get(i)
      for (const c of line.keys()) if (!columns.has(c)) throw Error('第 ' + (i + 1) + ' 行含无表头的数据')
      return Object.fromEntries([...line].map(([c, v]) => [columns.get(c), v]))
    })
  }

  async function workbook(file, buffer, legacy) {
    const { read, utils, unzipSync } = await reader('Excel')
    const bytes = new Uint8Array(buffer)
    const signature = legacy ? [208, 207, 17, 224, 161, 177, 26, 225] : [80, 75, 3, 4]
    if (!signature.every((v, i) => v === bytes[i])) throw Error('Excel 文件格式与扩展名不符或已加密')
    if (!legacy) {
      // Read the ZIP directory without inflating any entries.
      let size = 0
      unzipSync(bytes, {
        filter(entry) {
          size += entry.originalSize
          if (size > expandedLimit) throw Error('工作簿解压后超过 64 MiB，请拆分文件')
          return false
        },
      })
    }
    let book
    try {
      book = read(bytes, { type: 'array', cellHTML: false, cellFormula: false })
      if (!book.SheetNames.length) throw Error()
    } catch {
      throw Error('无法读取 Excel 工作簿，请检查文件是否损坏或加密')
    }
    return {
      sheets: book.SheetNames,
      isEmpty(sheet) {
        return !Object.entries(book.Sheets[sheet] || {}).some(
          ([key, cell]) => !key.startsWith('!') && cell.v != null && cell.v !== '',
        )
      },
      select(sheet) {
        if (!book.SheetNames.includes(sheet)) throw Error('请选择工作表')
        try {
          return {
            name: file.name + ' · ' + sheet,
            workbookId: file.size + '-' + file.lastModified,
            rows: sheetRows(book.Sheets[sheet], utils),
          }
        } catch (e) {
          throw Error('工作表「' + sheet + '」 · ' + e.message)
        }
      },
    }
  }

  function normalize(value) {
    if (typeof value === 'bigint') return Number.isSafeInteger(Number(value)) ? Number(value) : String(value)
    if (value instanceof Date) return value.toISOString()
    if (Array.isArray(value) || ArrayBuffer.isView(value)) return Array.from(value, normalize)
    // Optional fields of Parquet structs may be absent in individual records.
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(([, v]) => v != null)
          .map(([k, v]) => [k, normalize(v)]),
      )
    return value
  }

  async function parquet(file) {
    const { parquetMetadata, parquetReadObjects, gunzipSync, decompress } = await reader('Parquet')
    if (file.byteLength < 12 || new DataView(file).getUint32(0) !== 0x50415231)
      throw Error('Parquet 文件头无效或已加密')
    const metadata = parquetMetadata(file)
    if (!Number(metadata.num_rows)) throw Error('Parquet 文件没有记录')
    if (
      Number(metadata.num_rows) > rowLimit ||
      metadata.row_groups.reduce((n, g) => n + Number(g.total_byte_size), 0) > expandedLimit
    )
      throw Error('Parquet 超过 10 万条或解压后超过 64 MiB，请拆分文件')
    const compressors = {
      GZIP: (data, length) => gunzipSync(data, { out: new Uint8Array(length) }),
      ZSTD: (data, length) => decompress(data, new Uint8Array(length)),
    }
    for (const group of metadata.row_groups) {
      for (const column of group.columns) {
        const codec = column.meta_data?.codec
        if (!['UNCOMPRESSED', 'SNAPPY', 'GZIP', 'ZSTD'].includes(codec))
          throw Error('暂不支持 Parquet 压缩方式 ' + codec)
      }
    }
    const rows = await parquetReadObjects({ file, metadata, compressors })
    return rows.map(normalize)
  }

  async function open(file, { keepWorkbook = false } = {}) {
    if (file.size > 5 * 1024 * 1024) throw Error('每份文件上限为 5 MiB')
    const buffer = await file.arrayBuffer()
    if (/\.xlsx?$/i.test(file.name)) {
      const book = await workbook(file, buffer, /\.xls$/i.test(file.name))
      return !keepWorkbook && book.sheets.length === 1 ? book.select(book.sheets[0]) : book
    }
    const rows = /\.parquet$/i.test(file.name)
      ? await parquet(buffer)
      : adapter.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer), file.name)
    return { name: file.name, rows }
  }
  async function openAll(files, acceptedExtensions) {
    const sources = []
    const skipped = []
    for (const file of files) {
      try {
        if (acceptedExtensions && !acceptedExtensions.some((ext) => file.name.toLowerCase().endsWith(ext)))
          throw Error('不支持此文件格式')
        const source = await open(file, { keepWorkbook: true })
        if (!source.sheets) {
          sources.push(source)
          continue
        }
        for (const sheet of source.sheets) {
          try {
            if (source.isEmpty(sheet)) throw Error('工作表「' + sheet + '」为空')
            sources.push(source.select(sheet))
          } catch (error) {
            skipped.push(file.name + ' · ' + error.message)
          }
        }
      } catch (error) {
        skipped.push(file.name + ' · ' + error.message)
      }
    }
    return { sources, skipped }
  }
  function bindDrop(area, zone, onFiles, isBusy = () => false) {
    area.ondragover = (event) => {
      if (!isBusy() && event.dataTransfer.types.includes('Files')) {
        event.preventDefault()
        zone.classList.add('dragging')
      }
    }
    area.ondragleave = () => zone.classList.remove('dragging')
    area.ondrop = (event) => {
      event.preventDefault()
      event.stopPropagation()
      zone.classList.remove('dragging')
      if (!isBusy()) onFiles(event.dataTransfer.files)
    }
  }
  return { open, openAll, bindDrop }
})()
if (typeof module !== 'undefined') module.exports = RetrievalFiles
