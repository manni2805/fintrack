/** What pdfkit 0.21 has and @types/pdfkit 0.17 does not declare yet. */
declare namespace PDFKit.Mixins {
  interface TableOptions {
    /** The first rows, drawn again at the top of every page that the table continues on. */
    headerRows?: number;
  }

  /** The font of a row or column; a table takes fonts from these and from cells only. */
  interface TableFont {
    src?: PDFFontSource;
    family?: string;
    size?: number;
  }

  interface RowStyle {
    font?: TableFont;
  }

  interface ColumnStyle {
    font?: TableFont;
  }
}
