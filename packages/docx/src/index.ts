import { tableCapabilities } from "./table.ts"

export const manuscriptFormat = "docx" as const
export { openManuscript, readGuideBlocks, requestedFonts } from "./inspect.ts"

export { tableCapabilities }
export const docxCapabilities = Object.freeze({
  ...tableCapabilities, paperSize:true, orientation:true, marginTopMm:true, marginBottomMm:true,
  marginLeftMm:true, marginRightMm:true, gutterMm:true, headerDistanceMm:true, footerDistanceMm:true,
  bold:true, italic:true, underline:true, color:true, firstLineMm:true, leftIndentMm:true,
  rightIndentMm:true, keepTogether:true, keepWithNext:true, widowControl:true, pageBreakBefore:true,
  headingLevel:true, captionParts:true, pageNumbering:true, refreshToc:true, insertToc:true,
})
