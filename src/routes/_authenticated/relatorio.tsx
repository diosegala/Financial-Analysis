import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download, Sparkles } from "lucide-react";
import { pageHead } from "@/lib/head";
import { useCurrentUser } from "@/lib/auth";
import { byId, useDreLines, useUnits } from "@/lib/catalog";
import { callAi, useAccountCompare, useAnalysis, type Analysis } from "@/lib/compare";
import { fmtLine, lineLabel, dreValue, useDreReport } from "@/lib/dre";
import { fmtBRL, fmtPct } from "@/lib/format";
import {
  companyResults,
  plannedCosts,
  plannedResult,
  SUPPORT_BASIS_LABELS,
  useGuardrailSettings,
  useGuardrailUnits,
  useGuardrails,
  useSupportAllocation,
} from "@/lib/guardrails";
import { usePlanning } from "@/lib/planning";
import { SUBMISSION_LABELS, useSubmissions, type SubmissionStatus } from "@/lib/submissions";
import { reportAlerts, resultAfterSupport, topAccounts, type ReportUnit } from "@/lib/board-report";
import {
  Achado,
  Cabecalho,
  CapaRelatorio,
  Destaque,
  ItemNumerado,
  dataPorExtenso,
  tabelaClasse,
} from "@/components/report/report-ui";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/relatorio")({
  head: pageHead("Relatório do plano", "Resumo do plano financeiro da CUPOLA, por unidade."),
  component: RelatorioPage,
});

/** Diferença com sinal e palavra: "R$ 10 acima" ou "R$ 10 abaixo". */
const acimaAbaixo = (valor: number, referencia: number) => {
  const d = Math.round(valor - referencia);
  if (d === 0) return "igual";
  return `${fmtBRL(Math.abs(d))} ${d > 0 ? "acima" : "abaixo"}`;
};
const variacao = (valor: number, referencia: number) =>
  referencia
    ? `${valor >= referencia ? "+" : "−"}${fmtPct(Math.abs(valor / referencia - 1))}`
    : "—";

function RelatorioPage() {
  const { versionId, scenarioId, version, scenario } = usePlanning();
  const { data: user, isLoading } = useCurrentUser();
  const { data: units } = useUnits();
  const { data: settings } = useGuardrailSettings(scenarioId);
  const { data: rows } = useGuardrailUnits(scenarioId);
  const { data: guardrails } = useGuardrails(scenarioId);
  const { data: submissions } = useSubmissions(versionId);
  const { data: allocation } = useSupportAllocation(scenarioId);
  const { data: analysis } = useAnalysis(versionId, null);

  if (!isLoading && user && !user.isFinanceiro) return <Navigate to="/plano" />;
  if (!guardrails || !units || !settings)
    return <p className="p-8 text-sm text-muted-foreground">Carregando o relatório…</p>;

  const unitMap = byId(units);
  const typed = new Map((rows ?? []).map((r) => [r.unit_id, r]));
  const statusOf = new Map((submissions ?? []).map((s) => [s.unit_id, s]));
  const list: ReportUnit[] = [...guardrails]
    .sort(
      (a, b) =>
        a.kind.localeCompare(b.kind) * -1 ||
        (unitMap.get(a.unitId)?.sort_order ?? 0) - (unitMap.get(b.unitId)?.sort_order ?? 0),
    )
    .map((g) => ({
      g,
      name: unitMap.get(g.unitId)?.name ?? "—",
      support: allocation?.find((x) => x.unitId === g.unitId)?.cost ?? 0,
      status: statusOf.get(g.unitId)?.status ?? "rascunho",
    }));
  const business = list.filter((u) => u.g.kind === "negocio");
  const support = list.filter((u) => u.g.kind !== "negocio");
  const sum = (xs: ReportUnit[], fn: (u: ReportUnit) => number) =>
    xs.reduce((t, u) => t + fn(u), 0);

  const target = Number(settings.result_target ?? 0);
  const { lancado } = companyResults(list.map((u) => u.g));
  const revenue = sum(business, (u) => u.g.plannedRevenue);
  const floors = sum(business, (u) => u.g.floor ?? 0);
  const costs = sum(list, (u) => plannedCosts(u.g));
  const ceiling = sum(list, (u) => u.g.ceiling);
  const base2026 = sum(list, (u) => u.g.baseExpense + u.g.basePayroll);
  const supportTotal = (allocation ?? []).reduce((t, x) => t + x.cost, 0);
  const approved = list.filter((u) => u.status === "aprovado").length;
  const alerts = reportAlerts(list, target, lancado);
  const activeIds = units.filter((u) => u.active).map((u) => u.id);
  const year = version?.year ?? "";
  let secao = 0;

  return (
    <article className="relatorio min-h-screen bg-background text-foreground print:bg-white">
      <CapaRelatorio
        rotulo="Plano financeiro"
        titulo={`CUPOLA ${year}`}
        detalhes={[
          version?.name,
          scenario?.name && `Cenário ${scenario.name}`,
          `Gerado em ${dataPorExtenso()}`,
          `${approved} de ${list.length} planos aprovados`,
        ]}
        acoes={
          <>
            <Button variant="outline" size="sm" className="gap-1.5" asChild>
              <Link to="/plano" search={(prev: Record<string, unknown>) => prev}>
                <ArrowLeft className="h-4 w-4" /> Voltar ao Plano
              </Link>
            </Button>
            <Button size="sm" className="gap-1.5" onClick={() => window.print()}>
              <Download className="h-4 w-4" /> Baixar PDF
            </Button>
          </>
        }
      />

      <div className="relatorio-conteudo mx-auto grid max-w-5xl gap-12 px-5 pb-20 sm:px-8">
        <div className="destaques -mt-16 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Destaque
            escuro
            rotulo="Resultado do plano"
            valor={fmtBRL(lancado)}
            ruim={target > 0 && lancado < target}
            detalhe={
              target > 0
                ? `Alvo de ${fmtBRL(target)}: ${acimaAbaixo(lancado, target)}`
                : "Receita − impostos e comissões − custos"
            }
          />
          <Destaque
            rotulo="Receita das unidades de negócio"
            valor={fmtBRL(revenue)}
            ruim={revenue < floors}
            detalhe={`${acimaAbaixo(revenue, floors)} da soma dos compromissos (${fmtBRL(floors)})`}
          />
          <Destaque
            rotulo="Custos lançados"
            valor={fmtBRL(costs)}
            ruim={costs > ceiling}
            detalhe={`${ceiling ? fmtPct(costs / ceiling) : "—"} do limite de ${fmtBRL(ceiling)}`}
          />
          <Destaque
            rotulo="Custos contra 2026"
            valor={variacao(costs, base2026)}
            detalhe={`${fmtBRL(base2026)} em 2026; corte pedido de ${fmtPct(Number(settings.cost_cut_pct ?? 0))}`}
          />
        </div>

        <section className="secao-relatorio grid gap-5">
          <Cabecalho numero={++secao} titulo={`A CUPOLA em ${year}`}>
            O plano de cada unidade: a receita lançada contra a receita-compromisso, os custos
            contra o limite e o resultado antes e depois da parte das áreas de apoio.
          </Cabecalho>
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className={tabelaClasse}>
              <thead>
                <tr>
                  <th className="text-left">Unidade</th>
                  <th className="text-right">Receita-compromisso</th>
                  <th className="text-right">Receita lançada</th>
                  <th className="text-right">Custos lançados</th>
                  <th className="text-right">Resultado direto</th>
                  <th className="text-right">Apoio rateado</th>
                  <th className="text-right">Após o apoio</th>
                  <th className="text-left">Plano</th>
                </tr>
              </thead>
              <tbody>
                {list.map((u) => {
                  const neg = u.g.kind === "negocio";
                  const after = resultAfterSupport(u);
                  return (
                    <tr key={u.g.unitId}>
                      <td className="font-semibold">
                        {u.name}
                        {!neg && (
                          <span className="block text-[11px] font-normal text-[#6b7078]">
                            apoio
                          </span>
                        )}
                      </td>
                      <td className="text-right tabular-nums">
                        {neg ? fmtBRL(u.g.floor ?? 0) : "—"}
                      </td>
                      <td className="text-right tabular-nums">
                        {neg ? fmtBRL(u.g.plannedRevenue) : "—"}
                        {neg && u.g.floor ? (
                          <Diff valor={u.g.plannedRevenue} referencia={u.g.floor} maiorBom />
                        ) : null}
                      </td>
                      <td className="text-right tabular-nums">
                        {fmtBRL(plannedCosts(u.g))}
                        {u.g.ceiling > 0 && (
                          <Diff
                            valor={plannedCosts(u.g)}
                            referencia={u.g.ceiling}
                            rotulo="do limite"
                          />
                        )}
                      </td>
                      <td
                        className={`text-right tabular-nums ${plannedResult(u.g) < 0 && neg ? "text-destructive" : ""}`}
                      >
                        {neg ? fmtBRL(plannedResult(u.g)) : "—"}
                      </td>
                      <td className="text-right tabular-nums">{neg ? fmtBRL(u.support) : "—"}</td>
                      <td
                        className={`text-right font-semibold tabular-nums ${neg && after < 0 ? "text-destructive" : ""}`}
                      >
                        {neg ? fmtBRL(after) : "—"}
                      </td>
                      <td className="text-[12px] whitespace-nowrap">
                        {SUBMISSION_LABELS[u.status as SubmissionStatus] ?? u.status}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-[#f5f2eb] font-bold">
                  <td>CUPOLA</td>
                  <td className="text-right tabular-nums">{fmtBRL(floors)}</td>
                  <td className="text-right tabular-nums">
                    {fmtBRL(revenue)}
                    <Diff valor={revenue} referencia={floors} maiorBom />
                  </td>
                  <td className="text-right tabular-nums">
                    {fmtBRL(costs)}
                    <Diff valor={costs} referencia={ceiling} rotulo="do limite" />
                  </td>
                  <td className="text-right tabular-nums">
                    {fmtBRL(sum(business, (u) => plannedResult(u.g)))}
                  </td>
                  <td className="text-right tabular-nums">{fmtBRL(supportTotal)}</td>
                  <td
                    className={`text-right tabular-nums ${lancado < 0 ? "text-destructive" : ""}`}
                  >
                    {fmtBRL(lancado)}
                  </td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
          <p className="text-[13px] leading-[1.55] text-[#6b7078]">
            Resultado direto = receita lançada − impostos e comissões − custos lançados. As áreas de
            apoio custam {fmtBRL(supportTotal)}, divididos entre as unidades de negócio{" "}
            {SUPPORT_BASIS_LABELS[allocation?.[0]?.basis ?? "igual"]}. Na linha CUPOLA, o resultado
            após o apoio é o resultado da empresa.
          </p>
          <DreResumo unitIds={activeIds} />
        </section>

        <section className="secao-relatorio grid gap-5">
          <Cabecalho numero={++secao} titulo="Pontos de atenção">
            O que o plano mostra hoje, por regra: receita abaixo do compromisso, custos acima do
            limite, unidade com resultado negativo depois do apoio e planos ainda não aprovados.
          </Cabecalho>
          {alerts.length === 0 ? (
            <p className="text-[15px] text-[#3a3f47]">
              Nenhum ponto de atenção: todas as unidades estão dentro do compromisso e do limite.
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {alerts.map((a) => (
                <Achado key={a.title} titulo={a.title} tom={a.tone}>
                  {a.text}
                </Achado>
              ))}
            </div>
          )}
        </section>

        {analysis ? (
          <LeituraPlano numero={++secao} leitura={analysis.content} em={analysis.at} />
        ) : (
          <GerarLeitura />
        )}

        {business.map((u) => (
          <UnidadeSecao
            key={u.g.unitId}
            numero={++secao}
            u={u}
            base2026Revenue={
              Number(typed.get(u.g.unitId)?.floor_actual ?? 0) +
              Number(typed.get(u.g.unitId)?.floor_projected ?? 0)
            }
            comentario={statusOf.get(u.g.unitId)?.comment ?? null}
          />
        ))}

        <section className="secao-relatorio grid gap-5">
          <Cabecalho numero={++secao} titulo="Áreas de apoio">
            As áreas que atendem as unidades de negócio. O custo delas é dividido entre as unidades
            de negócio
            {revenue > 0 &&
              supportTotal > 0 &&
              ` e pesa ${fmtPct(supportTotal / revenue)} da receita`}
            .
          </Cabecalho>
          <div className="overflow-x-auto rounded-2xl border border-border bg-card">
            <table className={tabelaClasse}>
              <thead>
                <tr>
                  <th className="text-left">Área</th>
                  <th className="text-right">Custos em 2026</th>
                  <th className="text-right">Limite</th>
                  <th className="text-right">Custos lançados</th>
                  <th className="text-right">Contra 2026</th>
                  <th className="text-left">Plano</th>
                </tr>
              </thead>
              <tbody>
                {support.map((u) => {
                  const base = u.g.baseExpense + u.g.basePayroll;
                  return (
                    <tr key={u.g.unitId}>
                      <td className="font-semibold">{u.name}</td>
                      <td className="text-right tabular-nums">{fmtBRL(base)}</td>
                      <td className="text-right tabular-nums">{fmtBRL(u.g.ceiling)}</td>
                      <td className="text-right tabular-nums">
                        {fmtBRL(plannedCosts(u.g))}
                        {u.g.ceiling > 0 && (
                          <Diff
                            valor={plannedCosts(u.g)}
                            referencia={u.g.ceiling}
                            rotulo="do limite"
                          />
                        )}
                      </td>
                      <td className="text-right tabular-nums">
                        {variacao(plannedCosts(u.g), base)}
                      </td>
                      <td className="text-[12px] whitespace-nowrap">
                        {SUBMISSION_LABELS[u.status as SubmissionStatus] ?? u.status}
                      </td>
                    </tr>
                  );
                })}
                <tr className="bg-[#f5f2eb] font-bold">
                  <td>Total</td>
                  <td className="text-right tabular-nums">
                    {fmtBRL(sum(support, (u) => u.g.baseExpense + u.g.basePayroll))}
                  </td>
                  <td className="text-right tabular-nums">
                    {fmtBRL(sum(support, (u) => u.g.ceiling))}
                  </td>
                  <td className="text-right tabular-nums">
                    {fmtBRL(sum(support, (u) => plannedCosts(u.g)))}
                  </td>
                  <td className="text-right tabular-nums">
                    {variacao(
                      sum(support, (u) => plannedCosts(u.g)),
                      sum(support, (u) => u.g.baseExpense + u.g.basePayroll),
                    )}
                  </td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <p className="text-[13px] leading-[1.55] text-[#6b7078]">
          Números do Planejamento {year} em {dataPorExtenso()}. Custos são despesas mais folha; a
          folha aparece só pelo total de cada unidade. Os valores de 2026 são o realizado no Omie,
          com a projeção dos meses que faltavam.
        </p>
      </div>
    </article>
  );
}

/** Linha pequena embaixo do valor: quanto ele está acima ou abaixo da referência. */
function Diff({
  valor,
  referencia,
  maiorBom = false,
  rotulo,
}: {
  valor: number;
  referencia: number;
  /** Receita: acima é bom. Custos: acima é ruim. */
  maiorBom?: boolean;
  /** Em vez de acima/abaixo, mostra o percentual da referência (ex.: "92% do limite"). */
  rotulo?: string;
}) {
  if (!referencia) return null;
  const d = Math.round(valor - referencia);
  const bom = maiorBom ? d >= 0 : d <= 0;
  const texto = rotulo ? `${fmtPct(valor / referencia)} ${rotulo}` : acimaAbaixo(valor, referencia);
  return (
    <span
      className={`block text-[11px] font-semibold whitespace-nowrap ${bom ? "text-[#2f7d32]" : "text-destructive"}`}
    >
      {texto}
    </span>
  );
}

/** A DRE da empresa, só com o total do ano. */
function DreResumo({ unitIds }: { unitIds: string[] }) {
  const { versionId, scenarioId } = usePlanning();
  const { data: lines } = useDreLines();
  const { data: values } = useDreReport(versionId, scenarioId, unitIds);
  const active = (lines ?? []).filter((l) => l.active).sort((a, b) => a.sort_order - b.sort_order);
  if (!values || active.length === 0) return null;
  const receita = active.find((l) => l.kind === "lancada" && l.sign > 0);
  const base = dreValue(values, receita?.id, 0);
  return (
    <div className="dre-resumo grid gap-3">
      <h3 className="text-[15px] font-bold">DRE da empresa no ano</h3>
      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className={tabelaClasse}>
          <thead>
            <tr>
              <th className="text-left">Linha</th>
              <th className="text-right">{"Total do ano"}</th>
              <th className="text-right">% da receita</th>
            </tr>
          </thead>
          <tbody>
            {active.map((l) => {
              const v = dreValue(values, l.id, 0);
              const forte = l.kind === "subtotal" || l.kind === "percentual";
              return (
                <tr key={l.id} className={forte ? "bg-[#f5f2eb] font-bold" : ""}>
                  <td>{lineLabel(l)}</td>
                  <td className="text-right tabular-nums">{fmtLine(l, v)}</td>
                  <td className="text-right tabular-nums text-[#6b7078]">
                    {l.kind !== "percentual" && base ? fmtPct(Math.abs(v) / base) : ""}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Uma unidade de negócio: números principais e as maiores receitas e despesas lançadas. */
function UnidadeSecao({
  numero,
  u,
  base2026Revenue,
  comentario,
}: {
  numero: number;
  u: ReportUnit;
  base2026Revenue: number;
  comentario: string | null;
}) {
  const { versionId, scenarioId } = usePlanning();
  const { data: accounts } = useAccountCompare(versionId, scenarioId, u.g.unitId);
  const { g } = u;
  const costs = plannedCosts(g);
  const base2026Costs = g.baseExpense + g.basePayroll;
  const result = plannedResult(g);
  const receitas = topAccounts(accounts ?? [], "receita");
  const despesas = topAccounts(accounts ?? [], "despesa");
  return (
    <section className="secao-relatorio secao-unidade grid gap-5">
      <Cabecalho numero={numero} titulo={u.name} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Destaque
          rotulo="Receita lançada"
          valor={fmtBRL(g.plannedRevenue)}
          ruim={!!g.floor && g.plannedRevenue < g.floor}
          detalhe={
            <>
              {g.floor
                ? `${acimaAbaixo(g.plannedRevenue, g.floor)} do compromisso`
                : "Sem compromisso"}
              {base2026Revenue > 0 &&
                ` · ${variacao(g.plannedRevenue, base2026Revenue)} contra 2026`}
            </>
          }
        />
        <Destaque
          rotulo="Custos lançados"
          valor={fmtBRL(costs)}
          ruim={g.ceiling > 0 && costs > g.ceiling}
          detalhe={
            <>
              {g.ceiling ? `${acimaAbaixo(costs, g.ceiling)} do limite` : "Sem limite"}
              {base2026Costs > 0 && ` · ${variacao(costs, base2026Costs)} contra 2026`}
            </>
          }
        />
        <Destaque
          rotulo="Resultado direto"
          valor={fmtBRL(result)}
          ruim={result < 0}
          detalhe={g.plannedRevenue ? `${fmtPct(result / g.plannedRevenue)} da receita` : undefined}
        />
        <Destaque
          escuro
          rotulo="Após o apoio"
          valor={fmtBRL(resultAfterSupport(u))}
          ruim={resultAfterSupport(u) < 0}
          detalhe={`${fmtBRL(u.support)} de apoio rateado`}
        />
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <TopTabela titulo="Maiores receitas" dados={receitas} />
        <TopTabela titulo="Maiores despesas (sem a folha)" dados={despesas} />
      </div>
      <p className="text-[13px] leading-[1.55] text-[#6b7078]">
        Impostos e comissões: {fmtBRL(g.plannedVariable)}
        {g.plannedRevenue ? ` (${fmtPct(g.plannedVariable / g.plannedRevenue)} da receita)` : ""}.
        Folha: {fmtBRL(g.plannedPayroll)}. Despesas: {fmtBRL(g.plannedExpense)}.
      </p>
      {comentario && (
        <Achado titulo="Comentário do envio">
          <span className="whitespace-pre-line">{comentario}</span>
        </Achado>
      )}
    </section>
  );
}

function TopTabela({
  titulo,
  dados,
}: {
  titulo: string;
  dados: { total: number; top: { name: string; amount: number }[] };
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <table className={tabelaClasse}>
        <thead>
          <tr>
            <th className="text-left">{titulo}</th>
            <th className="text-right">No ano</th>
            <th className="text-right">Parte</th>
          </tr>
        </thead>
        <tbody>
          {dados.top.length === 0 && (
            <tr>
              <td colSpan={3} className="text-[#6b7078]">
                Nada lançado.
              </td>
            </tr>
          )}
          {dados.top.map((x) => (
            <tr key={x.name}>
              <td>{x.name}</td>
              <td className="text-right whitespace-nowrap tabular-nums">{fmtBRL(x.amount)}</td>
              <td className="text-right tabular-nums text-[#6b7078]">
                {dados.total ? fmtPct(x.amount / dados.total) : "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Botão que pede a leitura ao Claude. Demora alguns segundos e tem custo: só roda no clique. */
function BotaoLeitura({ refazer }: { refazer: boolean }) {
  const { versionId, scenarioId } = usePlanning();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [segundos, setSegundos] = useState<number | null>(null);
  return (
    <div className="print-hidden grid justify-items-start gap-2">
      <Button
        size="sm"
        variant={refazer ? "outline" : "default"}
        className="gap-1.5"
        disabled={busy || !versionId || !scenarioId}
        onClick={async () => {
          setBusy(true);
          setErro(null);
          const inicio = Date.now();
          try {
            const message = await callAi({
              version_id: versionId,
              scenario_id: scenarioId,
              unit_id: null,
            });
            setSegundos(Math.round((Date.now() - inicio) / 1000));
            if (message) setErro(message);
            else await queryClient.invalidateQueries({ queryKey: ["dre_analyses"] });
          } catch (e) {
            setSegundos(Math.round((Date.now() - inicio) / 1000));
            setErro((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Sparkles className="h-4 w-4" />
        {busy
          ? "Lendo o plano… (cerca de 1 minuto)"
          : refazer
            ? "Gerar a leitura de novo"
            : "Gerar a leitura do plano"}
      </Button>
      {erro && (
        <p className="max-w-3xl text-[13px] text-destructive">
          A leitura não foi gerada{segundos !== null ? ` (depois de ${segundos} s)` : ""}: {erro}
        </p>
      )}
    </div>
  );
}

/** Sem leitura gravada: só um convite na tela, que não sai no PDF. */
function GerarLeitura() {
  return (
    <section className="print-hidden grid gap-3 rounded-2xl border border-dashed border-border bg-card p-6">
      <h2 className="titulo-marca text-[18px]">Leitura do plano</h2>
      <p className="max-w-3xl text-[15px] leading-[1.6] text-[#3a3f47]">
        O Claude lê os números do plano (receita, custos, limites, DRE e o peso do apoio) e aponta
        os gargalos, onde ajustar e como o ano tende a fechar. A leitura fica gravada e entra neste
        relatório.
      </p>
      <BotaoLeitura refazer={false} />
    </section>
  );
}

/** A leitura do Claude: resumo, gargalos, onde ajustar e como o ano tende a fechar. */
function LeituraPlano({ numero, leitura, em }: { numero: number; leitura: Analysis; em: string }) {
  return (
    <section className="secao-relatorio grid gap-5">
      <Cabecalho numero={numero} titulo="Leitura do plano" />
      <p className="max-w-3xl text-[17px] leading-[1.65]">{leitura.resumo}</p>
      {leitura.gargalos.length > 0 && (
        <div className="grid gap-3">
          <h3 className="text-[15px] font-bold">Gargalos</h3>
          {leitura.gargalos.map((g, i) => (
            <ItemNumerado key={g.titulo} ordem={i + 1} titulo={g.titulo}>
              {g.explicacao}
            </ItemNumerado>
          ))}
        </div>
      )}
      {leitura.ajustes.length > 0 && (
        <div className="grid gap-3">
          <h3 className="text-[15px] font-bold">Caminhos para resolver</h3>
          {leitura.ajustes.map((a, i) => (
            <ItemNumerado key={a.titulo} ordem={i + 1} titulo={a.titulo}>
              {a.explicacao}
            </ItemNumerado>
          ))}
        </div>
      )}
      {leitura.previsao && <Achado titulo="Como o ano tende a fechar">{leitura.previsao}</Achado>}
      <p className="text-[13px] leading-[1.55] text-[#6b7078]">
        Análise automática do Claude, gerada em {new Date(em).toLocaleString("pt-BR")}. Usa só os
        números do plano e não conhece os motivos das mudanças: é um ponto de partida para a
        conversa, não uma decisão.
      </p>
      <BotaoLeitura refazer />
    </section>
  );
}
