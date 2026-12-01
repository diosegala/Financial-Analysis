import type { ReactNode } from "react";

// Peças do relatório impresso, no mesmo visual dos relatórios da CUPOLA para clientes: capa grafite, rótulo em lima,
// títulos em caixa-alta, cartões claros e seções numeradas.

export const dataPorExtenso = (d: Date = new Date()) =>
  d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });

/** Capa escura: logo, rótulo, título e linha de detalhes. As ações não saem na impressão. */
export function CapaRelatorio({
  rotulo,
  titulo,
  detalhes,
  acoes,
}: {
  rotulo: string;
  titulo: string;
  detalhes: Array<string | null | undefined | false>;
  acoes?: ReactNode;
}) {
  return (
    <header className="relatorio-capa bg-[#0f1114] text-[#f5f2eb]">
      <div className="mx-auto flex max-w-5xl flex-col gap-10 px-5 pt-7 pb-24 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <img src="/brand/cupola-branca.png" alt="CUPOLA" className="capa-logo h-8 w-auto" />
          {acoes && <div className="print-hidden flex flex-wrap gap-2">{acoes}</div>}
        </div>
        <img src="/brand/cupola-simbolo.png" alt="" className="capa-simbolo hidden" />
        <div className="grid gap-4">
          <span className="text-[12px] font-bold tracking-[0.16em] text-primary uppercase">
            {rotulo}
          </span>
          <h1 className="titulo-marca text-[30px] sm:text-[46px]">{titulo}</h1>
          <p className="text-[15px] text-[#9ea2a8]">{detalhes.filter(Boolean).join(" · ")}</p>
        </div>
      </div>
    </header>
  );
}

/** Número e título da seção. */
export function Cabecalho({
  numero,
  titulo,
  children,
}: {
  numero?: number;
  titulo: string;
  children?: ReactNode;
}) {
  return (
    <div className="cabecalho-secao grid gap-1">
      {numero !== undefined && (
        <span className="titulo-marca text-[13px] text-[#6b7078]">
          {String(numero).padStart(2, "0")}
        </span>
      )}
      <h2 className="titulo-marca text-[20px] sm:text-[22px]">{titulo}</h2>
      {children && <p className="max-w-3xl text-[15px] leading-[1.6] text-[#3a3f47]">{children}</p>}
    </div>
  );
}

/** Cartão de destaque: rótulo, número grande e uma linha de detalhe. */
export function Destaque({
  rotulo,
  valor,
  detalhe,
  escuro = false,
  ruim = false,
}: {
  rotulo: string;
  valor: string;
  detalhe?: ReactNode;
  escuro?: boolean;
  ruim?: boolean;
}) {
  return (
    <div
      className={`destaque grid content-start gap-1 rounded-2xl border p-5 ${
        escuro ? "border-[#0f1114] bg-[#0f1114] text-[#f5f2eb]" : "border-border bg-card"
      }`}
    >
      <span className={`text-[13px] font-semibold ${escuro ? "text-primary" : "text-[#3a3f47]"}`}>
        {rotulo}
      </span>
      <span
        className={`titulo-marca text-[22px] leading-[1.6] tabular-nums ${
          ruim ? (escuro ? "text-[#ff8a80]" : "text-destructive") : ""
        }`}
      >
        {valor}
      </span>
      {detalhe && (
        <span className={`text-[13px] ${escuro ? "text-[#9ea2a8]" : "text-[#6b7078]"}`}>
          {detalhe}
        </span>
      )}
    </div>
  );
}

/** Cartão de achado: título e texto, com uma faixa colorida para o tom. */
export function Achado({
  titulo,
  children,
  tom = "neutro",
}: {
  titulo: string;
  children: ReactNode;
  tom?: "grave" | "atencao" | "neutro";
}) {
  const faixa =
    tom === "grave"
      ? "border-l-destructive"
      : tom === "atencao"
        ? "border-l-[#e0a100]"
        : "border-l-primary";
  return (
    <article
      className={`achado grid content-start gap-2 rounded-2xl border border-l-4 border-border bg-card p-5 ${faixa}`}
    >
      <h3 className="text-[17px] leading-[1.3] font-bold">{titulo}</h3>
      <div className="text-[15px] leading-[1.6] text-[#3a3f47]">{children}</div>
    </article>
  );
}

/** Item numerado, no estilo das prioridades: número em quadrado grafite e texto ao lado. */
export function ItemNumerado({
  ordem,
  titulo,
  children,
}: {
  ordem: number;
  titulo: string;
  children: ReactNode;
}) {
  return (
    <article className="prioridade grid grid-cols-[auto_1fr] gap-4 rounded-2xl border border-border bg-card p-5 sm:gap-5">
      <span className="titulo-marca grid size-11 place-items-center rounded-xl bg-[#0f1114] text-[20px] leading-none text-primary">
        {ordem}
      </span>
      <div className="grid min-w-0 gap-2">
        <h3 className="text-[17px] leading-[1.3] font-bold">{titulo}</h3>
        <div className="text-[15px] leading-[1.6] text-[#3a3f47]">{children}</div>
      </div>
    </article>
  );
}

/** Tabela no estilo do relatório: cabeçalho em caixa-alta sobre fundo areia. */
export const tabelaClasse =
  "tabela-relatorio w-full border-collapse text-[13px] leading-[1.45] [&_td]:border-t [&_td]:border-border [&_td]:px-3 [&_td]:py-2 [&_td]:align-top [&_th]:bg-[#f5f2eb] [&_th]:px-3 [&_th]:py-2.5 [&_th]:text-[11px] [&_th]:font-bold [&_th]:tracking-[0.08em] [&_th]:text-[#6b7078] [&_th]:uppercase";
