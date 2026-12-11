import { z } from "zod";
import type { StatusCandidatura, VagaSalva } from "../store/tipos.js";

/**
 * Formato dos arquivos trocados com o Claude Duet no repositório privado da fila.
 * Enxutos de propósito: o Duet lê e escreve o mínimo (menos tokens).
 * Funções puras: sem rede, sem disco, data recebida por parâmetro.
 *
 *   fila.json          escrito pelo radar-vagas, lido pelo Duet
 *   candidaturas.json  escrito pelo Duet (um array), importado e esvaziado pelo radar-vagas
 */

export const ARQUIVO_FILA = "fila.json";
export const ARQUIVO_CANDIDATURAS = "candidaturas.json";

export interface VagaNaFila {
  /** Copie para `vagaId` em candidaturas.json. */
  id: string;
  titulo: string;
  empresa: string;
  url: string;
}

export interface FilaDuet {
  geradaEm: string;
  vagas: VagaNaFila[];
}

/** Vagas já vêm ordenadas por score (`listarFila`). */
export function montarFila(vagas: readonly VagaSalva[], geradaEm: Date): FilaDuet {
  return {
    geradaEm: geradaEm.toISOString(),
    vagas: vagas.map((v) => ({ id: v.id, titulo: v.titulo, empresa: v.empresa, url: v.url })),
  };
}

const textoOpcional = z
  .string()
  .trim()
  .nullish()
  .transform((v) => (v ? v : null));

const entradaSchema = z.object({
  vagaId: z.string().trim().min(1),
  status: z.enum(["enviada", "manual", "falhou", "pulada"]),
  /** Por que ficou manual, falhou ou foi pulada. */
  motivo: textoOpcional,
  /** Como se candidatou: "formulario", "email", "gupy", "linkedin"... */
  via: textoOpcional.transform((v) => v?.toLowerCase() ?? null),
  /** Opcional; sem data, vale a hora da importação. */
  data: z
    .string()
    .trim()
    .refine((v) => !Number.isNaN(Date.parse(v)), "data inválida")
    .transform((v) => new Date(v).toISOString())
    .nullish()
    .transform((v) => v ?? null),
});

/** Uma linha de candidaturas.json, como o Duet escreve. */
export interface EntradaCandidatura {
  vagaId: string;
  status: StatusCandidatura;
  motivo: string | null;
  via: string | null;
  data: string | null;
}

export interface LeituraCandidaturas {
  validas: EntradaCandidatura[];
  /** Entradas malformadas, como vieram (ficam no arquivo para correção). */
  invalidas: Array<{ indice: number; erro: string; bruto: unknown }>;
}

/**
 * Lê o candidaturas.json escrito pelo Duet. Uma entrada malformada é separada
 * sem descartar as outras; JSON inválido ou que não seja array lança erro.
 */
export function lerCandidaturas(texto: string): LeituraCandidaturas {
  let dados: unknown;
  try {
    dados = JSON.parse(texto);
  } catch {
    throw new Error(`${ARQUIVO_CANDIDATURAS} não é um JSON válido`);
  }
  if (!Array.isArray(dados)) {
    throw new Error(`${ARQUIVO_CANDIDATURAS} deve ser um array de candidaturas`);
  }

  const validas: EntradaCandidatura[] = [];
  const invalidas: LeituraCandidaturas["invalidas"] = [];
  dados.forEach((bruto: unknown, indice) => {
    const r = entradaSchema.safeParse(bruto);
    if (r.success) {
      validas.push(r.data);
    } else {
      invalidas.push({
        indice,
        bruto,
        erro: r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "),
      });
    }
  });
  return { validas, invalidas };
}
