import type { Contrato, Modalidade, Nivel, Vaga, VagaBruta } from "./tipos.js";
import { contemTermo, posicaoTermo } from "./termos.js";

/** Emoji e o que vem colado neles: seletor de variação, ZWJ, tom de pele, bandeiras. */
const EMOJI =
  /\p{Extended_Pictographic}|\p{Emoji_Modifier}|[\u{1F1E6}-\u{1F1FF}]|\u200D|\uFE0E|\uFE0F/gu;
/** Acentos que sobram depois do NFD ("ç" vira "c" + cedilha). */
const ACENTO = /\p{M}/gu;
const TAG_COLCHETES = /\[[^\]]*\]/g;
const PREFIXO_VAGA = /^vaga (?:para|de)\s+/;

/**
 * Minúsculas, sem acento, sem emoji, espaços colapsados e aparados.
 * Mantém pontuação que importa para stack: ".", "#", "+", "/", "-", "(", ")".
 */
export function normalizarTexto(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(EMOJI, "")
    .replace(ACENTO, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * `normalizarTexto` + remove tags entre colchetes ("[Remoto]")
 * e os prefixos "vaga para" / "vaga de". Usado na deduplicação.
 */
export function normalizarTitulo(titulo: string): string {
  return normalizarTexto(titulo.replace(TAG_COLCHETES, " ")).replace(PREFIXO_VAGA, "").trim();
}

/** Termos de cada nível. Ordem importa só no desempate dos labels. */
const TERMOS_NIVEL: ReadonlyArray<readonly [Nivel, readonly string[]]> = [
  ["estagio", ["estagio", "estagiario", "estagiaria", "estagiario(a)", "intern", "internship"]],
  ["junior", ["junior", "jr", "jr."]],
  ["pleno", ["pleno", "mid-level", "mid level"]],
  ["senior", ["senior", "sr", "sr."]],
  ["especialista", ["especialista", "specialist"]],
];

/** O nível cujo termo aparece primeiro no texto, ou `null`. */
function nivelNoTexto(texto: string): Nivel | null {
  let melhor: { nivel: Nivel; posicao: number } | null = null;
  for (const [nivel, termos] of TERMOS_NIVEL) {
    for (const termo of termos) {
      const posicao = posicaoTermo(texto, termo);
      if (posicao !== -1 && (melhor === null || posicao < melhor.posicao)) {
        melhor = { nivel, posicao };
      }
    }
  }
  return melhor?.nivel ?? null;
}

function inferirNivel(labels: readonly string[], titulo: string): Nivel {
  for (const label of labels) {
    const nivel = nivelNoTexto(label);
    if (nivel) return nivel;
  }
  return nivelNoTexto(titulo) ?? "desconhecido";
}

const TERMOS_MODALIDADE: ReadonlyArray<readonly [Modalidade, readonly string[]]> = [
  ["remoto", ["remoto", "remota", "remote", "home office", "anywhere"]],
  ["hibrido", ["hibrido", "hibrida", "hybrid", "flexivel"]],
  ["presencial", ["presencial", "onsite", "on-site", "on site", "in-office", "in office"]],
];

function modalidadeNoTexto(texto: string): Modalidade | null {
  for (const [modalidade, termos] of TERMOS_MODALIDADE) {
    if (termos.some((termo) => contemTermo(texto, termo))) return modalidade;
  }
  return null;
}

/** Fonte estruturada → labels → tags do título → resto do título → local. */
function inferirModalidade(bruta: VagaBruta, labels: readonly string[]): Modalidade {
  const tagsTitulo = (bruta.titulo.match(TAG_COLCHETES) ?? []).map(normalizarTexto);
  const candidatos = [
    bruta.modalidadeBruta === null
      ? null
      : modalidadeNoTexto(normalizarTexto(bruta.modalidadeBruta)),
    ...labels.map(modalidadeNoTexto),
    ...tagsTitulo.map(modalidadeNoTexto),
    modalidadeNoTexto(normalizarTitulo(bruta.titulo)),
    bruta.local === null ? null : modalidadeNoTexto(normalizarTexto(bruta.local)),
  ];
  return candidatos.find((m): m is Modalidade => m !== null) ?? "desconhecida";
}

/** Contratos específicos ganham de "outros"/"contrato" (PJ + Contrato = pj). */
const TERMOS_CONTRATO: ReadonlyArray<readonly [Contrato, readonly string[]]> = [
  ["clt", ["clt"]],
  ["pj", ["pj"]],
  ["freelance", ["freelance", "freela", "freelancer"]],
  ["estagio", ["estagio"]],
  ["outro", ["outros", "outro", "contrato"]],
];

function inferirContrato(labels: readonly string[]): Contrato {
  for (const [contrato, termos] of TERMOS_CONTRATO) {
    if (labels.some((label) => termos.some((termo) => contemTermo(label, termo)))) {
      return contrato;
    }
  }
  return "desconhecido";
}

/** Converte a vaga crua da fonte em `Vaga`, inferindo nível, modalidade e contrato. */
export function normalizarVaga(bruta: VagaBruta): Vaga {
  const titulo = bruta.titulo.trim();
  const tituloNormalizado = normalizarTitulo(titulo);
  const empresa = bruta.empresa ?? "desconhecida";
  const labels = bruta.labels.map(normalizarTexto).filter((label) => label !== "");

  return {
    id: `${bruta.fonte}:${bruta.origem}:${bruta.idExterno}`,
    fonte: bruta.fonte,
    origem: bruta.origem,
    url: bruta.url,
    titulo,
    tituloNormalizado,
    empresa,
    empresaNormalizada: normalizarTexto(empresa),
    descricao: bruta.descricao,
    descricaoNormalizada: normalizarTexto(bruta.descricao),
    labels,
    local: bruta.local,
    nivel: inferirNivel(labels, tituloNormalizado),
    modalidade: inferirModalidade(bruta, labels),
    contrato: inferirContrato(labels),
    publicadaEm: bruta.publicadaEm,
  };
}
