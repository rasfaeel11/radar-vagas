import type { EmpresaConfig } from "../config/arquivos.js";
import type { VagaBruta } from "../core/tipos.js";
import { limparHtml } from "./html.js";
import type { AdaptadorFonte, FetchFn } from "./tipos.js";

/**
 * Pandapé (InfoJobs): página pública de vagas de cada empresa em
 * `https://{slug}.pandape.infojobs.com.br/`. Não há API JSON: lemos o HTML da
 * listagem (paginada, mais recentes primeiro) e o detalhe de cada vaga nova.
 * O robots.txt libera tudo menos `/Apply/`, que não é tocado.
 */

export interface OpcoesPandape {
  fetchFn?: FetchFn;
  /** Referência para deduzir o ano da data ("11 dez"). Padrão: agora. */
  agora?: () => Date;
  /** Limite de páginas da listagem por execução. */
  maxPaginas?: number;
}

export interface CardPandape {
  id: string;
  titulo: string;
  local: string | null;
  modalidade: string | null;
  contrato: string | null;
  jornada: string | null;
  /** Texto da data como aparece no card ("11 dez", "Hoje"). */
  data: string;
}

/** Brasil não tem horário de verão desde 2019: o dia das vagas é contado em UTC−3. */
const OFFSET_MS = -3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;

const MESES: Record<string, number> = {
  jan: 0,
  fev: 1,
  mar: 2,
  abr: 3,
  mai: 4,
  jun: 5,
  jul: 6,
  ago: 7,
  set: 8,
  out: 9,
  nov: 10,
  dez: 11,
};

function decodificar(texto: string): string {
  return limparHtml(texto).replace(/\s+/g, " ").trim();
}

/** Lê os cards da listagem e se esta é a última página. */
export function lerListagem(html: string): { cards: CardPandape[]; ultima: boolean } {
  const cards: CardPandape[] = [];
  const reCard =
    /<a[^>]*class="card card-vacancy[^"]*"[^>]*href="\/Detail\/(\d+)"[^>]*>([\s\S]*?)<\/a>/g;
  for (const [, id, corpo] of html.matchAll(reCard)) {
    if (!id || !corpo) continue;
    const titulo = /<h3[^>]*title="([^"]*)"/.exec(corpo)?.[1];
    if (!titulo) continue;

    const campos = new Map<string, string>();
    const reCampo = /<i class="icon icon-([\w-]+)"><\/i>\s*<\/div>([^<]*)</g;
    for (const [, icone, valor] of corpo.matchAll(reCampo)) {
      const texto = decodificar(valor ?? "");
      if (icone && texto) campos.set(icone, texto);
    }

    cards.push({
      id,
      titulo: decodificar(titulo),
      local: campos.get("location-pin-1") ?? null,
      modalidade: campos.get("buildings") ?? null,
      contrato: campos.get("sheet") ?? null,
      jornada: campos.get("clock") ?? null,
      data: decodificar(/class="vacancy-date[^"]*">([^<]*)</.exec(corpo)?.[1] ?? ""),
    });
  }

  const ultima = /name="IsLast"[^>]*value="True"/i.test(html) || cards.length === 0;
  return { cards, ultima };
}

/** Texto do detalhe da vaga: bloco "description" (sem requisitos de formação nem "Sobre a empresa"). */
export function lerDescricao(html: string): string {
  const inicio = html.indexOf('id="description"');
  if (inicio < 0) return "";
  const resto = html.slice(inicio);
  const fim = ['id="Requirements"', 'id="VacancyDetailEnd"']
    .map((marca) => resto.indexOf(marca))
    .filter((i) => i > 0)
    .sort((a, b) => a - b)[0];
  return limparHtml(`<div ${resto.slice(0, fim ?? resto.length)}`);
}

/** Início (00:00 em UTC−3) do dia local de `data`, em ms. */
function inicioDoDia(data: Date): number {
  const local = data.getTime() + OFFSET_MS;
  return local - (local % DIA_MS) - OFFSET_MS;
}

/**
 * Converte a data do card em ISO (00:00 de UTC−3 daquele dia). Sem ano no card:
 * usa o ano de `agora`, ou o anterior se a data cairia no futuro (dezembro visto em janeiro).
 * Formato desconhecido devolve `null`.
 */
export function interpretarData(texto: string, agora: Date): string | null {
  const t = texto.trim().toLowerCase();
  const hoje = inicioDoDia(agora);
  if (t === "hoje") return new Date(hoje).toISOString();
  if (t === "ontem") return new Date(hoje - DIA_MS).toISOString();

  const m = /^(\d{1,2})\s+([a-zç]{3})\w*\.?(?:\s+(\d{4}))?$/.exec(t);
  const mes = m?.[2] ? MESES[m[2]] : undefined;
  if (!m || mes === undefined) return null;

  const dia = Number(m[1]);
  const anoAgora = new Date(agora.getTime() + OFFSET_MS).getUTCFullYear();
  const montar = (ano: number) => Date.UTC(ano, mes, dia) - OFFSET_MS;
  let ms = m[3] ? montar(Number(m[3])) : montar(anoAgora);
  if (!m[3] && ms > hoje + DIA_MS) ms = montar(anoAgora - 1);
  return new Date(ms).toISOString();
}

/** Cria um adaptador para a página de vagas do Pandapé de uma empresa. */
export function criarFontePandape(
  empresa: EmpresaConfig,
  opcoes: OpcoesPandape = {},
): AdaptadorFonte {
  const fetchFn: FetchFn = opcoes.fetchFn ?? fetch;
  const agora = opcoes.agora ?? (() => new Date());
  const maxPaginas = opcoes.maxPaginas ?? 10;

  if (!/^[a-z0-9-]+$/i.test(empresa.slug)) {
    throw new Error(`Pandapé: slug inválido "${empresa.slug}"`);
  }
  const base = `https://${empresa.slug}.pandape.infojobs.com.br`;

  async function baixar(url: string): Promise<string> {
    const resposta = await fetchFn(url, {
      headers: { Accept: "text/html", "User-Agent": "radar-vagas" },
    });
    if (!resposta.ok) {
      throw new Error(`Pandapé (${empresa.slug}) retornou HTTP ${resposta.status} em ${url}`);
    }
    return resposta.text();
  }

  return {
    nome: `pandape:${empresa.slug}`,
    async buscar(desde: Date): Promise<VagaBruta[]> {
      const referencia = agora();
      // O card só tem o dia: compara por dia para não perder vaga publicada no dia de `desde`.
      const limite = inicioDoDia(desde);
      const novas: Array<{ card: CardPandape; publicadaEm: string }> = [];

      for (let pagina = 1; pagina <= maxPaginas; pagina++) {
        const { cards, ultima } = lerListagem(await baixar(`${base}/?PageNumber=${pagina}`));
        let chegouNasAntigas = false;
        for (const card of cards) {
          const publicadaEm = interpretarData(card.data, referencia) ?? referencia.toISOString();
          if (Date.parse(publicadaEm) < limite) {
            chegouNasAntigas = true;
            continue;
          }
          novas.push({ card, publicadaEm });
        }
        if (ultima || chegouNasAntigas) break;
      }

      const vagas: VagaBruta[] = [];
      for (const { card, publicadaEm } of novas) {
        const url = `${base}/Detail/${card.id}`;
        vagas.push({
          fonte: "pandape",
          origem: empresa.slug,
          idExterno: card.id,
          titulo: card.titulo,
          empresa: empresa.nome,
          descricao: lerDescricao(await baixar(url)),
          url,
          local: card.local,
          labels: [card.contrato, card.jornada].filter((v): v is string => Boolean(v)),
          modalidadeBruta: card.modalidade,
          publicadaEm,
        });
      }
      return vagas;
    },
  };
}

export function criarFontesPandape(
  empresas: readonly EmpresaConfig[],
  opcoes: OpcoesPandape = {},
): AdaptadorFonte[] {
  return empresas.map((empresa) => criarFontePandape(empresa, opcoes));
}
