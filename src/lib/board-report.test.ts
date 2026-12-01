import { describe, expect, it } from "vitest";
import { reportAlerts, resultAfterSupport, topAccounts, type ReportUnit } from "./board-report";
import type { Guardrail } from "./guardrails";

const guard = (p: Partial<Guardrail>): Guardrail => ({
  unitId: "u",
  kind: "negocio",
  floorSuggested: null,
  floor: null,
  variableRate: 0,
  floorNet: null,
  baseExpense: 0,
  basePayroll: 0,
  basePayrollAuto: 0,
  expenseLimitAuto: 0,
  payrollLimitAuto: 0,
  expenseLimit: 0,
  payrollLimit: 0,
  ceiling: 0,
  plannedRevenue: 0,
  plannedVariable: 0,
  plannedExpense: 0,
  plannedPayroll: 0,
  ...p,
});
const unit = (p: Partial<Guardrail>, extra: Partial<ReportUnit> = {}): ReportUnit => ({
  g: guard(p),
  name: "A",
  support: 0,
  status: "aprovado",
  ...extra,
});

describe("reportAlerts", () => {
  it("sem problemas, não aponta nada", () => {
    const u = unit({ floor: 100, plannedRevenue: 120, ceiling: 50, plannedExpense: 40 });
    expect(reportAlerts([u], 10, 80)).toEqual([]);
  });

  it("aponta receita abaixo do compromisso e custos acima do limite", () => {
    const u = unit({
      floor: 100,
      plannedRevenue: 80,
      ceiling: 50,
      plannedExpense: 40,
      plannedPayroll: 20,
    });
    const titles = reportAlerts([u], 0, 0).map((a) => a.title);
    expect(titles).toEqual(["A: receita abaixo do compromisso", "A: custos acima do limite"]);
  });

  it("aponta resultado negativo depois do apoio", () => {
    const u = unit({ plannedRevenue: 100, plannedExpense: 90 }, { support: 20 });
    expect(resultAfterSupport(u)).toBe(-10);
    expect(reportAlerts([u], 0, 0).map((a) => a.title)).toEqual([
      "A: resultado negativo depois do apoio",
    ]);
  });

  it("empresa abaixo do alvo vem primeiro; plano não aprovado e sem receita vêm por último", () => {
    const sem = unit({ plannedRevenue: 0 }, { name: "B", status: "rascunho" });
    const rasc = unit({ floor: 100, plannedRevenue: 50 }, { status: "enviado" });
    const alerts = reportAlerts([sem, rasc], 100, 40);
    expect(alerts.map((a) => a.tone)).toEqual(["grave", "grave", "atencao", "atencao"]);
    expect(alerts[0]!.title).toBe("A CUPOLA está abaixo do resultado alvo");
    expect(alerts.map((a) => a.title)).toContain("B ainda não lançou receita");
    expect(alerts.at(-1)!.title).toBe("A: plano ainda não aprovado");
  });

  it("áreas de apoio não têm alerta de receita", () => {
    const apoio = unit({ kind: "apoio", ceiling: 10, plannedExpense: 5 });
    expect(reportAlerts([apoio], 0, 0)).toEqual([]);
  });
});

describe("topAccounts", () => {
  it("soma o ano por categoria do tipo pedido e ordena pelo maior", () => {
    const rows = [
      { name: "X", kind: "receita", month: 1, planned: 10 },
      { name: "X", kind: "receita", month: 2, planned: 10 },
      { name: "Y", kind: "receita", month: 1, planned: 30 },
      { name: "Z", kind: "despesa", month: 1, planned: 99 },
      { name: "W", kind: "receita", month: 3, planned: 0 },
    ];
    const r = topAccounts(rows, "receita", 1);
    expect(r.total).toBe(50);
    expect(r.top).toEqual([{ name: "Y", amount: 30 }]);
  });
});
