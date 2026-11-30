import { mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import type Database from "better-sqlite3";

export const PREFIXO_BACKUP = "radar-";
export const SUFIXO_BACKUP = ".db";
export const MANTER_PADRAO = 7;

export interface OpcoesBackup {
  /** Diretório de destino (criado se não existir). */
  diretorio: string;
  /** Data usada no nome do arquivo (injeção para testes). */
  agora: Date;
  /** Quantos backups mais recentes manter; os mais antigos são apagados. */
  manter?: number;
}

export interface ResultadoBackup {
  arquivo: string;
  removidos: string[];
}

/** `2026-11-30T08:05:09.123Z` → `radar-20261130-080509.db` (UTC, ordenável). */
export function nomeArquivoBackup(agora: Date): string {
  const iso = agora.toISOString();
  const data = iso.slice(0, 10).replaceAll("-", "");
  const hora = iso.slice(11, 19).replaceAll(":", "");
  return `${PREFIXO_BACKUP}${data}-${hora}${SUFIXO_BACKUP}`;
}

function ehArquivoBackup(nome: string): boolean {
  return /^radar-\d{8}-\d{6}\.db$/.test(nome);
}

/**
 * Faz um backup consistente do banco com a API online do SQLite
 * (`db.backup`, seguro com WAL e com o app rodando) e apaga os backups
 * antigos, mantendo só os `manter` mais recentes.
 */
export async function fazerBackup(
  db: Database.Database,
  opcoes: OpcoesBackup,
): Promise<ResultadoBackup> {
  const manter = opcoes.manter ?? MANTER_PADRAO;
  if (!Number.isInteger(manter) || manter < 1) {
    throw new Error(`"manter" deve ser um inteiro ≥ 1 (recebido: ${manter})`);
  }

  mkdirSync(opcoes.diretorio, { recursive: true });
  const arquivo = path.join(opcoes.diretorio, nomeArquivoBackup(opcoes.agora));
  await db.backup(arquivo);

  const existentes = readdirSync(opcoes.diretorio).filter(ehArquivoBackup).sort();
  const excedentes = existentes.slice(0, Math.max(0, existentes.length - manter));
  const removidos = excedentes.map((nome) => {
    const caminho = path.join(opcoes.diretorio, nome);
    rmSync(caminho, { force: true });
    return caminho;
  });

  return { arquivo, removidos };
}
