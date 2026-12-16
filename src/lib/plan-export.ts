import { MONTHS } from "./format";

/** Número com vírgula decimal e sem "R$": o Excel em português lê como número. */
export const csvNum = (v: number) => v.toFixed(2).replace(".", ",");
/** Texto entre aspas, com as aspas internas dobradas (o nome pode ter ";" ou aspas). */
export const csvText = (t: string | null | undefined) => `"${(t ?? "").replace(/"/g, '""')}"`;

/** Uma categoria da grade de receitas, como a tela mostra. */
export interface ExportCategory {
  name: string;
  /** Total da categoria por mês (12 posições). */
  months: number[];
  /** Os lançamentos (clientes). Vazio, ou `merged`, sai uma linha só com o total da categoria. */
  lines: { description: string | null; values: Map<number, number> }[];
  /** Produto da planilha que junta várias contas: sai como uma linha, como na tela. */
  merged?: boolean;
}

const sum = (vs: number[]) => vs.reduce((a, v) => a + v, 0);

/**
 * CSV (separador ;, com BOM) da grade de receitas: Categoria; Cliente; os 12 meses; Total. Uma linha por cliente,
 * subtotal nas categorias com mais de um cliente e, no fim, o total da unidade.
 */
export function categoryGridCsv(categories: ExportCategory[], unitName: string): string {
  const row = (cat: string, client: string, months: number[]) =>
    [csvText(cat), csvText(client), ...months.map(csvNum), csvNum(sum(months))].join(";");
  const out = [["Categoria", "Cliente", ...MONTHS, "Total"].join(";")];
  const totals = MONTHS.map(() => 0);
  for (const c of categories) {
    const months = MONTHS.map((_, i) => c.months[i] ?? 0);
    months.forEach((v, i) => (totals[i]! += v));
    const named = !c.merged && c.lines.some((l) => !!l.description?.trim());
    if (!named) {
      out.push(row(c.name, "", months));
      continue;
    }
    for (const l of c.lines)
      out.push(
        row(
          c.name,
          l.description?.trim() ?? "",
          MONTHS.map((_, i) => l.values.get(i + 1) ?? 0),
        ),
      );
    if (c.lines.length > 1) out.push(row(`Subtotal ${c.name}`, "", months));
  }
  out.push(row(`Total ${unitName}`, "", totals));
  return "\uFEFF" + out.join("\n");
}
