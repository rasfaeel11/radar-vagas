/**
 * Backup manual do banco: `npm run backup` (após `npm run build`).
 * Usa as mesmas variáveis do `.env` (DB_PATH, BACKUP_DIR, BACKUP_MANTER).
 * Pode rodar com o app ligado: usa a API online de backup do SQLite.
 */
import { existsSync } from "node:fs";
import Database from "better-sqlite3";
import { carregarArquivoEnv } from "./config/env.js";
import { fazerBackup, MANTER_PADRAO } from "./store/backup.js";

async function main(): Promise<void> {
  carregarArquivoEnv();
  const caminhoDb = process.env.DB_PATH?.trim() || "./data/radar.db";
  const diretorio = process.env.BACKUP_DIR?.trim() || "./data/backups";
  const manter = Number(process.env.BACKUP_MANTER?.trim() || MANTER_PADRAO);

  if (!existsSync(caminhoDb)) {
    throw new Error(`Banco não encontrado em ${caminhoDb}`);
  }

  const db = new Database(caminhoDb, { readonly: true, fileMustExist: true });
  try {
    const { arquivo, removidos } = await fazerBackup(db, {
      diretorio,
      agora: new Date(),
      manter,
    });
    console.log(`Backup salvo em ${arquivo}`);
    if (removidos.length > 0) console.log(`Removidos: ${removidos.join(", ")}`);
  } finally {
    db.close();
  }
}

main().catch((erro: unknown) => {
  console.error("Falha no backup:", erro);
  process.exit(1);
});
