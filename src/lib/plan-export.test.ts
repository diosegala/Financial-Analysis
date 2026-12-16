import { describe, expect, it } from "vitest";
import { categoryGridCsv, csvText } from "./plan-export";

const months = (m: Record<number, number>) => Array.from({ length: 12 }, (_, i) => m[i + 1] ?? 0);
const values = (m: Record<number, number>) =>
  new Map(Object.entries(m).map(([k, v]) => [Number(k), v]));
const lines = (csv: string) => csv.replace(/^\uFEFF/, "").split("\n");

describe("categoryGridCsv", () => {
  const csv = categoryGridCsv(
    [
      {
        name: "Receita fixa",
        months: months({ 1: 300, 2: 100.5 }),
        lines: [
          { description: "Cliente A", values: values({ 1: 100, 2: 100.5 }) },
          { description: 'Cliente "B"; filial', values: values({ 1: 200 }) },
        ],
      },
      { name: "Receita variável", months: months({ 3: 50 }), lines: [] },
    ],
    "Agência",
  );
  const rows = lines(csv);

  it("abre com BOM e o cabeçalho com os 12 meses e o total", () => {
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(rows[0]!.split(";")).toHaveLength(15);
    expect(rows[0]!.startsWith("Categoria;Cliente;")).toBe(true);
  });

  it("uma linha por cliente, com vírgula decimal e o total do ano", () => {
    const a = rows[1]!.split(";");
    expect(a.slice(0, 2)).toEqual(['"Receita fixa"', '"Cliente A"']);
    expect(a[2]).toBe("100,00");
    expect(a[3]).toBe("100,50");
    expect(a[14]).toBe("200,50");
  });

  it("protege aspas e ponto e vírgula no nome do cliente", () => {
    expect(rows[2]!.startsWith(`"Receita fixa";${csvText('Cliente "B"; filial')};`)).toBe(true);
    expect(csvText('Cliente "B"; filial')).toBe('"Cliente ""B""; filial"');
  });

  it("subtotal na categoria com vários clientes; categoria sem cliente sai numa linha", () => {
    expect(rows[3]!.startsWith('"Subtotal Receita fixa";"";300,00;100,50')).toBe(true);
    expect(rows[4]!.startsWith('"Receita variável";"";0,00;0,00;50,00')).toBe(true);
  });

  it("termina com o total da unidade", () => {
    const t = rows.at(-1)!.split(";");
    expect(t[0]).toBe('"Total Agência"');
    expect(t[14]).toBe("450,50");
    expect(rows).toHaveLength(6);
  });

  it("produto da planilha que junta contas sai numa linha só", () => {
    const r = lines(
      categoryGridCsv(
        [
          {
            name: "Evento X",
            merged: true,
            months: months({ 1: 30 }),
            lines: [
              { description: null, values: values({ 1: 10 }) },
              { description: null, values: values({ 1: 20 }) },
            ],
          },
        ],
        "Educação",
      ),
    );
    expect(r).toHaveLength(3);
    expect(r[1]!.startsWith('"Evento X";"";30,00')).toBe(true);
  });
});
