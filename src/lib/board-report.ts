import { plannedCosts, plannedResult, type Guardrail } from "./guardrails";
import { fmtBRL, fmtPct } from "./format";

/** Uma unidade no relatório da diretoria: o plano dela e a parte do apoio. */
export interface ReportUnit {
  g: Guardrail;
  name: string;
  /** Custo das áreas de apoio que cabe à unidade (só unidades de negócio). */
  support: number;
  /** Situação do envio do Planejamento: rascunho, enviado, devolvido ou aprovado. */
  status: string;
}

export interface ReportAlert {
  /** "grave" ameaça o resultado; "atencao" pede acompanhamento. */
  tone: "grave" | "atencao";
  title: string;
  text: string;
}

/** Resultado da unidade depois de pagar a sua parte das áreas de apoio. */
export const resultAfterSupport = (u: ReportUnit) => plannedResult(u.g) - u.support;

/**
 * Pontos de atenção do plano, calculados por regra (sem IA): receita abaixo do compromisso, custos acima do limite,
 * resultado negativo depois do apoio, unidade sem receita ou sem plano aprovado, e a empresa abaixo do alvo.
 */
export function reportAlerts(units: ReportUnit[], target: number, companyResult: number) {
  const alerts: ReportAlert[] = [];
  if (target > 0 && companyResult < target)
    alerts.push({
      tone: "grave",
      title: "A CUPOLA está abaixo do resultado alvo",
      text: `O resultado com o que foi lançado é ${fmtBRL(companyResult)}, ${fmtBRL(target - companyResult)} abaixo do alvo de ${fmtBRL(target)}.`,
    });
  for (const u of units) {
    const { g, name } = u;
    const business = g.kind === "negocio";
    if (business && g.plannedRevenue === 0) {
      alerts.push({
        tone: "atencao",
        title: `${name} ainda não lançou receita`,
        text: "Sem receita lançada, o resultado da unidade e o rateio do apoio ainda não dizem nada.",
      });
      continue;
    }
    if (business && g.floor && g.plannedRevenue < g.floor) {
      const gap = g.floor - g.plannedRevenue;
      alerts.push({
        tone: "grave",
        title: `${name}: receita abaixo do compromisso`,
        text: `Lançou ${fmtBRL(g.plannedRevenue)} contra ${fmtBRL(g.floor)} de receita-compromisso: ${fmtBRL(gap)} a menos (${fmtPct(gap / g.floor)}).`,
      });
    }
    const costs = plannedCosts(g);
    if (g.ceiling > 0 && costs > g.ceiling) {
      const over = costs - g.ceiling;
      alerts.push({
        tone: "grave",
        title: `${name}: custos acima do limite`,
        text: `Lançou ${fmtBRL(costs)} de despesas e folha contra o limite de ${fmtBRL(g.ceiling)}: ${fmtBRL(over)} acima (${fmtPct(over / g.ceiling)}).`,
      });
    }
    if (business && g.plannedRevenue > 0 && resultAfterSupport(u) < 0)
      alerts.push({
        tone: "grave",
        title: `${name}: resultado negativo depois do apoio`,
        text: `O resultado direto é ${fmtBRL(plannedResult(g))}; com ${fmtBRL(u.support)} de apoio rateado, a unidade fica em ${fmtBRL(resultAfterSupport(u))}.`,
      });
    if (u.status !== "aprovado")
      alerts.push({
        tone: "atencao",
        title: `${name}: plano ainda não aprovado`,
        text:
          u.status === "devolvido"
            ? "O plano foi devolvido para ajuste: os números podem mudar."
            : u.status === "enviado"
              ? "O plano foi enviado e aguarda a aprovação do financeiro."
              : "O plano ainda está em rascunho: os números podem mudar.",
      });
  }
  // Os graves primeiro; dentro de cada grupo, a ordem das unidades.
  return [...alerts.filter((a) => a.tone === "grave"), ...alerts.filter((a) => a.tone !== "grave")];
}

export interface AccountRow {
  name: string;
  kind: string;
  month: number;
  planned: number;
}

/** As maiores categorias de um tipo (receita ou despesa) no ano, pelo valor lançado. */
export function topAccounts(rows: AccountRow[], kind: string, limit = 5) {
  const sums = new Map<string, number>();
  for (const r of rows)
    if (r.kind === kind && r.month >= 1 && r.month <= 12)
      sums.set(r.name, (sums.get(r.name) ?? 0) + r.planned);
  const all = [...sums.entries()]
    .map(([name, amount]) => ({ name, amount }))
    .filter((x) => Math.round(x.amount) !== 0);
  const total = all.reduce((t, x) => t + x.amount, 0);
  return {
    total,
    top: all.sort((a, b) => b.amount - a.amount).slice(0, limit),
  };
}
