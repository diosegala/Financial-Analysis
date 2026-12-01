import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { Database, FileText, Lock, Unlock } from "lucide-react";
import { pageHead } from "@/lib/head";
import { BulkAdjustDialog } from "@/components/bulk-adjust";
import { OmieSync } from "@/components/omie-sync";
import { usePlanning } from "@/lib/planning";
import { IncomeTaxPanel } from "@/components/income-tax-panel";
import { useCurrentUser } from "@/lib/auth";
import { byId, useLucroReal, useUnits } from "@/lib/catalog";
import {
  companyResults,
  plannedCosts,
  plannedResult,
  SUPPORT_BASIS_LABELS,
  useGuardrailMutations,
  useSupportAllocation,
  useSupportShares,
  useGuardrailSettings,
  useGuardrailUnits,
  useGuardrails,
} from "@/lib/guardrails";
import { fmtBRL, fmtPct } from "@/lib/format";
import {
  SUBMISSION_LABELS,
  useSetUnitStatus,
  useSubmissions,
  type SubmissionStatus,
} from "@/lib/submissions";
import { Situation } from "@/components/category-grid";
import { DreTable } from "@/components/dre-table";
import { InfoTip } from "@/components/info-tip";
import { Field } from "@/components/form-fields";
import { NumberCell } from "@/components/number-cell";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export const Route = createFileRoute("/_authenticated/plano")({
  head: pageHead(
    "Plano CUPOLA",
    "O plano da empresa por unidade: receita, custos, limite e resultado.",
  ),
  component: PlanoPage,
});

/** Cabeçalho de coluna com explicação no ícone. */
function Th({
  children,
  info,
  right = true,
}: {
  children: ReactNode;
  info?: ReactNode;
  right?: boolean;
}) {
  return (
    <th className={`px-2 py-2 font-medium ${right ? "text-right" : ""}`}>
      {info && typeof children === "string" ? (
        // A última palavra fica junto do ícone, para ele não cair sozinho na linha de baixo.
        <>
          {children.split(" ").slice(0, -1).join(" ")}{" "}
          <span className="whitespace-nowrap">
            {children.split(" ").at(-1)}
            <InfoTip>{info}</InfoTip>
          </span>
        </>
      ) : (
        <>
          {children}
          {info && <InfoTip>{info}</InfoTip>}
        </>
      )}
    </th>
  );
}

function Big({
  label,
  value,
  bad,
  hint,
  info,
}: {
  label: string;
  value: string;
  bad?: boolean;
  /** O que o número quer dizer, em uma linha. */
  hint?: string;
  /** Explicação completa, no ícone ao lado do nome. */
  info?: ReactNode;
}) {
  return (
    <div className="rounded-md border border-border bg-card p-3">
      <div className="text-xs text-muted-foreground">
        {label}
        {info && <InfoTip>{info}</InfoTip>}
      </div>
      <div
        className={`font-mono text-xl font-semibold tabular-nums ${bad ? "text-destructive" : ""}`}
      >
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Receita lançada contra a receita-compromisso, no mesmo formato da situação dos custos. */
function RevenueVsFloor({ planned, floor }: { planned: number; floor: number | null }) {
  if (floor === null) return null;
  if (planned === 0) return <span className="text-muted-foreground">A preencher</span>;
  const diff = Math.round(planned - floor);
  if (diff === 0) return <span className="text-muted-foreground">no compromisso</span>;
  const title = floor
    ? `${fmtPct(Math.abs(diff) / floor)} ${diff > 0 ? "acima" : "abaixo"} da receita-compromisso`
    : undefined;
  return diff > 0 ? (
    <span className="font-medium text-emerald-700 dark:text-emerald-400" title={title}>
      {fmtBRL(diff)} acima
    </span>
  ) : (
    <span className="font-medium text-destructive" title={title}>
      {fmtBRL(-diff)} abaixo
    </span>
  );
}

function PlanoPage() {
  const { versionId, scenarioId, version } = usePlanning();
  const { data: user, isLoading } = useCurrentUser();
  const { data: units } = useUnits();
  const { data: settings } = useGuardrailSettings(scenarioId);
  const { data: rows } = useGuardrailUnits(scenarioId);
  const { data: guardrails } = useGuardrails(scenarioId);
  const { data: submissions } = useSubmissions(versionId);
  const { data: allocation } = useSupportAllocation(scenarioId);
  const { data: customShares } = useSupportShares(scenarioId, !!user?.isFinanceiro);
  const setUnitStatus = useSetUnitStatus();
  const m = useGuardrailMutations(scenarioId);
  const lucroReal = useLucroReal();
  const [busy, setBusy] = useState(false);
  const [confirmLoad, setConfirmLoad] = useState(false);
  const [bulkAdjust, setBulkAdjust] = useState(false);
  const [returning, setReturning] = useState<{ id: string; name: string } | null>(null);
  const [comment, setComment] = useState("");
  const [showDre, setShowDre] = useState(false);

  if (!isLoading && user && !user.isManagement) return <Navigate to="/planejamento" />;

  const isFin = !!user?.isFinanceiro;
  const published = !!settings?.published_at;
  const locked = !isFin || published;
  const unitMap = byId(units);
  const typed = new Map((rows ?? []).map((r) => [r.unit_id, r]));
  const statusOf = new Map((submissions ?? []).map((s) => [s.unit_id, s]));
  const list = [...(guardrails ?? [])].sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) * -1 ||
      (unitMap.get(a.unitId)?.sort_order ?? 0) - (unitMap.get(b.unitId)?.sort_order ?? 0),
  );
  const target = Number(settings?.result_target ?? 0);
  const { compromisso, lancado } = companyResults(list);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  const sumBy = (fn: (g: (typeof list)[number]) => number) => list.reduce((a, g) => a + fn(g), 0);
  const supportTotal = (allocation ?? []).reduce((t, x) => t + x.cost, 0);
  // Dividido pela receita, o apoio sobre a receita é igual em todas as unidades: vira uma frase, não uma coluna.
  const byRevenue = allocation?.[0]?.basis === "receita";
  const businessRevenue = sumBy((g) => (g.kind === "negocio" ? g.plannedRevenue : 0));
  // Corte: custos de 2026 (despesas + folha) menos o limite de 2027, por tipo de unidade.
  const costsOf = (kind: "negocio" | "apoio" | "todas") => {
    const rows = list.filter((g) =>
      kind === "todas" ? true : kind === "negocio" ? g.kind === "negocio" : g.kind !== "negocio",
    );
    const base = rows.reduce((t, g) => t + g.baseExpense + g.basePayroll, 0);
    const limit = rows.reduce((t, g) => t + g.ceiling, 0);
    return { base, limit, cut: base - limit };
  };
  const cutPct = Number(settings?.cost_cut_pct ?? 0);
  const supportNames = list
    .filter((g) => g.kind !== "negocio")
    .map((g) => unitMap.get(g.unitId)?.name ?? "")
    .filter(Boolean);
  const activeIds = (units ?? []).filter((u) => u.active).map((u) => u.id);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Plano CUPOLA"
        subtitle={`${version?.name ?? "…"} · Cada unidade recebe receita-compromisso e limite de custos; o diretor preenche o Planejamento da unidade.`}
        actions={
          isFin && (
            <div className="flex flex-wrap items-center gap-2">
              {published ? (
                <Badge className="gap-1">
                  <Lock className="h-3 w-3" /> Publicado para os diretores
                </Badge>
              ) : (
                <Badge variant="outline">Rascunho</Badge>
              )}
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5"
                disabled={busy || published}
                onClick={() => void run(m.suggest)}
              >
                <Database className="h-4 w-4" /> Calcular com o realizado de 2026
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || published}
                onClick={() => setConfirmLoad(true)}
              >
                Trazer despesas do ano anterior
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || published || !versionId}
                onClick={() => setBulkAdjust(true)}
              >
                Reajuste em lote
              </Button>
              <Button variant="outline" size="sm" className="gap-1.5" asChild>
                <Link to="/relatorio" search={(prev: Record<string, unknown>) => prev}>
                  <FileText className="h-4 w-4" /> Relatório do plano
                </Link>
              </Button>
              <Button
                size="sm"
                className="gap-1.5"
                disabled={busy || !settings?.suggested_at}
                onClick={() => void run(() => m.publish(!published))}
              >
                {published ? <Unlock className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                {published ? "Reabrir" : "Publicar para os diretores"}
              </Button>
            </div>
          )
        }
      />

      <section className="grid gap-4 rounded-md border border-border bg-card p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Resultado alvo da empresa (R$ no ano)">
          <NumberCell
            className="w-full"
            label="Resultado alvo"
            value={settings ? target : null}
            disabled={locked}
            onSave={(v) => void m.saveSettings({ result_target: v ?? 0 })}
          />
        </Field>
        <Field label="Corte de custos (%)">
          <NumberCell
            className="w-full"
            percent
            label="Corte de custos"
            value={settings ? Number(settings.cost_cut_pct) : null}
            disabled={locked}
            onSave={(v) => void m.saveSettings({ cost_cut_pct: v ?? 0 })}
          />
        </Field>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          {settings?.suggested_at
            ? `Ano base ${settings.base_year}: realizado do Omie até o último mês fechado, com os meses que faltam projetados. Limite de despesas = despesas de 2026 no Omie menos o corte. Limite de folha = custo atual da folha, com o reajuste em lote, menos o corte. Para um caso especial, digite o valor; vazio volta para o cálculo.`
            : "Clique em Calcular com o realizado de 2026 para obter a receita e o custo-base de cada unidade."}
          {Number(settings?.unassigned_revenue ?? 0) > 0 &&
            ` Há ${fmtBRL(Number(settings?.unassigned_revenue))} de receita do Omie sem unidade: distribua digitando a receita das unidades.`}
        </p>
      </section>

      <OmieSync />

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Big
          label="Resultado alvo"
          value={fmtBRL(target)}
          info="O resultado que a CUPOLA quer em 2027, definido no campo Resultado alvo acima."
        />
        <Big
          label="Resultado com o que já foi lançado"
          value={fmtBRL(lancado)}
          hint="Receita lançada − impostos e comissões − custos lançados."
          info="Soma do resultado de todas as unidades com o que está lançado hoje no Planejamento. As áreas de apoio entram com o custo delas. É o mesmo valor da Contribuição líquida na DRE."
        />
        <Big
          label={lancado < target ? "Falta para o alvo" : "Acima do alvo"}
          value={fmtBRL(Math.abs(target - lancado))}
          bad={lancado < target}
          hint={
            lancado < target
              ? "Quanto o resultado lançado ainda precisa subir para chegar ao alvo."
              : "O resultado lançado já passa do alvo."
          }
          info="Resultado alvo − resultado com o que já foi lançado. Diminui quando as unidades lançam mais receita ou menos custos."
        />
        <Big
          label="Resultado se as metas forem cumpridas"
          value={fmtBRL(compromisso)}
          bad={compromisso < target}
          hint={`Cada unidade de negócio fatura a receita-compromisso e todas gastam até o limite: ${fmtBRL(
            Math.abs(compromisso - target),
          )} ${compromisso < target ? "abaixo" : "acima"} do alvo.`}
          info="Uma simulação: cada unidade de negócio fatura a receita-compromisso (menos impostos e comissões) e todas as unidades, de negócio e de apoio, gastam exatamente o limite de custos. Mostra se as metas, somadas, chegam ao alvo. Não é o resultado lançado."
        />
      </section>

      <p className="text-sm text-muted-foreground">
        Resultado = receita lançada − impostos e comissões − custos lançados. Os campos de
        receita-compromisso e de limite vêm calculados. Para fixar outro valor em uma unidade,
        clique no campo e digite. Vazio, vale o cálculo. Passe o mouse em{" "}
        <InfoTip>Assim: cada ícone explica o número ao lado.</InfoTip> para ver o que cada coluna
        quer dizer.
      </p>
      <div className="overflow-x-auto rounded-md border border-border bg-card">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/50 text-left">
              <Th right={false}>Unidade</Th>
              <Th info="Receita que a unidade de negócio se compromete a faturar em 2027. Vem do realizado de 2026 no Omie (meses fechados mais a projeção dos que faltam), com o reajuste. Embaixo, o que sobra dela depois de impostos e comissões. Clique para digitar outro valor.">
                Receita-compromisso
              </Th>
              <Th info="Soma da receita que a unidade lançou no Planejamento para 2027. Embaixo, quanto ela está acima ou abaixo da receita-compromisso.">
                Receita lançada
              </Th>
              <Th info="Carga tributária sobre a receita lançada mais as comissões e repasses lançados.">
                Impostos e comissões
              </Th>
              <Th info="Teto das despesas de 2027: as despesas de 2026 no Omie menos o corte. Comissões e repasses ficam fora. Clique para digitar outro valor.">
                Limite de despesas
              </Th>
              <Th info="Teto da folha de 2027: o custo da folha de 2026 menos o corte. Clique para digitar outro valor.">
                Limite de folha
              </Th>
              <Th info="Despesas e folha lançadas para 2027. Embaixo, a comparação com a soma dos dois limites.">
                Custos lançados
              </Th>
              <Th info="Receita lançada − impostos e comissões − custos lançados. Ainda sem a parte das áreas de apoio, que aparece mais abaixo.">
                Resultado
              </Th>
              <Th
                right={false}
                info="Situação do Planejamento da unidade: rascunho, enviado ao financeiro, devolvido ou aprovado."
              >
                Envio
              </Th>
            </tr>
          </thead>
          <tbody>
            {list.map((g) => {
              const t = typed.get(g.unitId);
              const name = unitMap.get(g.unitId)?.name ?? "—";
              const s = statusOf.get(g.unitId);
              const status = (s?.status ?? "rascunho") as SubmissionStatus;
              return (
                <tr key={g.unitId} className="border-b border-border last:border-0">
                  <td className="px-2 py-1.5 font-medium">
                    <Link
                      to="/planejamento"
                      search={(prev: Record<string, unknown>) => ({ ...prev, u: g.unitId })}
                      className="underline-offset-2 hover:underline"
                    >
                      {name}
                    </Link>
                    {s?.comment && (
                      <div
                        className="max-w-40 truncate text-xs font-normal text-muted-foreground"
                        title={s.comment}
                      >
                        {s.comment}
                      </div>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    {g.kind === "negocio" ? (
                      <>
                        <NumberCell
                          label={`Receita-compromisso de ${name}`}
                          value={t?.floor_amount != null ? Number(t.floor_amount) : null}
                          placeholder={fmtBRL(g.floorSuggested ?? 0)}
                          className="w-28 placeholder:text-foreground"
                          disabled={locked}
                          onSave={(v) => void m.saveUnit(g.unitId, { floor_amount: v })}
                        />
                        {g.floorNet != null && (
                          <div
                            className="mt-0.5 whitespace-nowrap text-xs text-muted-foreground"
                            title={`${fmtBRL(g.floorNet)} sem impostos e comissões (${fmtPct(g.variableRate)} da receita)`}
                          >
                            líquida {fmtBRL(g.floorNet)}
                          </div>
                        )}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right">
                    <div className="font-mono tabular-nums">{fmtBRL(g.plannedRevenue)}</div>
                    {g.kind === "negocio" && (
                      <div className="text-xs">
                        <RevenueVsFloor planned={g.plannedRevenue} floor={g.floor} />
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                    {fmtBRL(g.plannedVariable)}
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <NumberCell
                      label={`Limite de despesas de ${name}`}
                      value={t?.expense_limit != null ? Number(t.expense_limit) : null}
                      placeholder={fmtBRL(g.expenseLimitAuto)}
                      className="w-28 placeholder:text-foreground"
                      disabled={locked}
                      onSave={(v) => void m.saveUnit(g.unitId, { expense_limit: v })}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <NumberCell
                      label={`Limite de folha de ${name}`}
                      value={t?.payroll_limit != null ? Number(t.payroll_limit) : null}
                      placeholder={fmtBRL(g.payrollLimitAuto)}
                      className="w-28 placeholder:text-foreground"
                      disabled={locked}
                      onSave={(v) => void m.saveUnit(g.unitId, { payroll_limit: v })}
                    />
                  </td>
                  <td className="px-2 py-1.5 text-right">
                    <div className="font-mono tabular-nums">{fmtBRL(plannedCosts(g))}</div>
                    <div className="whitespace-nowrap text-xs">
                      <Situation
                        planned={plannedCosts(g)}
                        limit={g.ceiling}
                        pending={!settings?.suggested_at}
                      />
                    </div>
                  </td>
                  <td
                    className={`whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums ${
                      plannedResult(g) < 0 ? "text-destructive" : ""
                    }`}
                  >
                    {fmtBRL(plannedResult(g))}
                  </td>
                  <td className="px-2 py-1.5">
                    <Badge
                      variant={
                        status === "aprovado"
                          ? "default"
                          : status === "devolvido"
                            ? "destructive"
                            : "secondary"
                      }
                    >
                      {SUBMISSION_LABELS[status]}
                    </Badge>
                    {isFin && version?.status !== "travado" && status === "enviado" && (
                      <div className="mt-1 flex gap-1.5">
                        <Button
                          size="sm"
                          onClick={() => void setUnitStatus(versionId!, g.unitId, "aprovado")}
                        >
                          Aprovar
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setComment("");
                            setReturning({ id: g.unitId, name });
                          }}
                        >
                          Devolver
                        </Button>
                      </div>
                    )}
                    {isFin && version?.status !== "travado" && status === "aprovado" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-1"
                        onClick={() => void setUnitStatus(versionId!, g.unitId, "rascunho")}
                      >
                        Reabrir
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
            {list.length > 0 && (
              <tr className="border-t border-border bg-muted/30 font-semibold">
                <td className="px-2 py-1.5">CUPOLA</td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                  {fmtBRL(sumBy((g) => g.floor ?? 0))}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right">
                  <div className="font-mono tabular-nums">
                    {fmtBRL(sumBy((g) => g.plannedRevenue))}
                  </div>
                  <div
                    className="text-xs"
                    title="Receita lançada das unidades de negócio contra a soma das receitas-compromisso."
                  >
                    <RevenueVsFloor
                      planned={businessRevenue}
                      floor={sumBy((g) => (g.kind === "negocio" ? (g.floor ?? 0) : 0))}
                    />
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                  {fmtBRL(sumBy((g) => g.plannedVariable))}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                  {fmtBRL(sumBy((g) => g.expenseLimit))}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                  {fmtBRL(sumBy((g) => g.payrollLimit))}
                </td>
                <td className="px-2 py-1.5 text-right">
                  <div className="font-mono tabular-nums">{fmtBRL(sumBy(plannedCosts))}</div>
                  <div className="whitespace-nowrap text-xs font-normal text-muted-foreground">
                    {fmtPct(
                      sumBy((g) => g.ceiling) ? sumBy(plannedCosts) / sumBy((g) => g.ceiling) : 0,
                    )}{" "}
                    do limite
                  </div>
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                  {fmtBRL(lancado)}
                </td>
                <td />
              </tr>
            )}
            {list.length === 0 && (
              <tr>
                <td colSpan={9} className="px-2 py-8 text-center text-muted-foreground">
                  Clique em Calcular com o realizado de 2026 para começar.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <section className="space-y-2">
        <div>
          <h2 className="text-lg font-semibold">Peso das áreas de apoio nas unidades</h2>
          <p className="text-sm text-muted-foreground">
            As áreas de apoio{supportNames.length > 0 && ` (${supportNames.join(", ")})`} custam{" "}
            {fmtBRL(supportTotal)} no plano.
            {byRevenue && businessRevenue > 0 ? (
              <>
                {" "}
                Cada unidade de negócio paga uma parte desse custo do tamanho da sua parte na
                receita (coluna Parte do apoio). Como a parte acompanha a receita, o apoio pesa
                igual em todas: {fmtBRL(supportTotal)} ÷ {fmtBRL(businessRevenue)} de receita ={" "}
                <strong>{fmtPct(supportTotal / businessRevenue)} da receita de cada unidade</strong>
                .
              </>
            ) : (
              ` Divididos ${SUPPORT_BASIS_LABELS[allocation?.[0]?.basis ?? "igual"]}.`
            )}
            {isFin &&
              " Para dividir por outro peso, digite o percentual em Critério; vazio em todas, volta para a receita."}
          </p>
        </div>
        <div className="overflow-x-auto rounded-md border border-border bg-card">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/50 text-left">
                <Th right={false}>Unidade</Th>
                <Th>Receita lançada</Th>
                <Th info="O resultado da unidade antes do apoio: a coluna Resultado da tabela acima.">
                  Resultado direto
                </Th>
                <Th info="A fatia do custo das áreas de apoio que cabe à unidade. Pela receita: receita da unidade ÷ receita de todas as unidades de negócio.">
                  Parte do apoio
                </Th>
                <Th info="Parte do apoio × custo das áreas de apoio.">Apoio rateado</Th>
                <Th info="Resultado direto − apoio rateado: o que a unidade deixa para a empresa depois de pagar a sua parte do apoio.">
                  Resultado após apoio
                </Th>
                {!byRevenue && (
                  <Th info="Apoio rateado ÷ receita lançada da unidade.">Apoio / receita</Th>
                )}
                {isFin && (
                  <Th info="Peso de cada unidade na divisão do apoio, se não for pela receita. Vazio em todas, vale a receita.">
                    Critério (%)
                  </Th>
                )}
              </tr>
            </thead>
            <tbody>
              {list
                .filter((g) => g.kind === "negocio")
                .map((g) => {
                  const a = allocation?.find((x) => x.unitId === g.unitId);
                  const name = unitMap.get(g.unitId)?.name ?? "—";
                  const after = plannedResult(g) - (a?.cost ?? 0);
                  return (
                    <tr key={g.unitId} className="border-b border-border last:border-0">
                      <td className="px-2 py-1.5 font-medium">{name}</td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                        {fmtBRL(g.plannedRevenue)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                        {fmtBRL(plannedResult(g))}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                        {fmtPct(a?.share ?? 0)}
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                        {fmtBRL(a?.cost ?? 0)}
                      </td>
                      <td
                        className={`whitespace-nowrap px-2 py-1.5 text-right font-mono font-semibold tabular-nums ${after < 0 ? "text-destructive" : ""}`}
                      >
                        {fmtBRL(after)}
                      </td>
                      {!byRevenue && (
                        <td className="whitespace-nowrap px-2 py-1.5 text-right font-mono tabular-nums">
                          {g.plannedRevenue ? fmtPct((a?.cost ?? 0) / g.plannedRevenue) : "—"}
                        </td>
                      )}
                      {isFin && (
                        <td className="px-2 py-1.5 text-right">
                          <NumberCell
                            className="ml-auto w-24"
                            percent
                            label={`Critério de ${name}`}
                            value={customShares?.get(g.unitId) ?? null}
                            disabled={locked}
                            onSave={(v) => void m.saveSupportShare(g.unitId, v)}
                          />
                        </td>
                      )}
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <div>
          <h2 className="text-lg font-semibold">Corte de custos em relação a 2026</h2>
          <p className="text-sm text-muted-foreground">
            Quanto cada grupo gasta a menos que em 2026 se ficar dentro do limite. Custos são
            despesas mais folha; o limite é o custo de 2026 menos o corte de {fmtPct(cutPct)}, ou o
            valor digitado na unidade.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ["negocio", "Unidades de negócio"],
              ["apoio", "Áreas de apoio"],
              ["todas", "CUPOLA"],
            ] as const
          ).map(([kind, label]) => {
            const c = costsOf(kind);
            return (
              <Big
                key={kind}
                label={`Corte: ${label}`}
                value={fmtBRL(c.cut)}
                hint={`Custos de 2026: ${fmtBRL(c.base)} → limite de 2027: ${fmtBRL(c.limit)}${
                  c.base ? ` (${fmtPct(c.cut / c.base)} a menos)` : ""
                }`}
                info="Custos de 2026 (despesas do Omie mais folha) − limite de custos de 2027. Se uma unidade tiver o limite digitado, o corte dela não é exatamente o percentual."
              />
            );
          })}
        </div>
      </section>

      <div className="space-y-2">
        <Button variant="outline" size="sm" onClick={() => setShowDre(!showDre)}>
          {showDre ? "Esconder a DRE da empresa" : "Ver a DRE da empresa"}
        </Button>
        {showDre && <DreTable unitIds={activeIds} title="CUPOLA" />}
        {showDre && isFin && lucroReal && <IncomeTaxPanel />}
      </div>

      {bulkAdjust && versionId && (
        <BulkAdjustDialog versionId={versionId} onClose={() => setBulkAdjust(false)} />
      )}

      <Dialog open={confirmLoad} onOpenChange={setConfirmLoad}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Trazer as despesas do ano anterior?</DialogTitle>
            <DialogDescription>
              Em todas as unidades, cada categoria sem lançamento recebe uma linha com os valores do
              ano anterior, para o diretor reduzir o que precisar. O que já foi lançado não muda.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmLoad(false)}>
              Cancelar
            </Button>
            <Button
              onClick={() => {
                setConfirmLoad(false);
                void run(async () => {
                  for (const id of activeIds) await m.loadReference(versionId!, id);
                });
              }}
            >
              Trazer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!returning} onOpenChange={(o) => !o && setReturning(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Devolver {returning?.name} para ajuste</DialogTitle>
          </DialogHeader>
          <Textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="O que precisa ser ajustado?"
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setReturning(null)}>
              Cancelar
            </Button>
            <Button
              disabled={!comment.trim()}
              onClick={async () => {
                if (returning)
                  await setUnitStatus(versionId!, returning.id, "devolvido", comment.trim());
                setReturning(null);
              }}
            >
              Devolver
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
