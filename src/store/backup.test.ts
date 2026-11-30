import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fazerBackup, nomeArquivoBackup } from "./backup.js";
import { abrirBanco } from "./banco.js";

describe("nomeArquivoBackup", () => {
  it("gera nome ordenável em UTC", () => {
    expect(nomeArquivoBackup(new Date("2026-11-30T08:05:09.123Z"))).toBe(
      "radar-20261130-080509.db",
    );
  });
});

describe("fazerBackup", () => {
  let pasta: string;
  let db: Database.Database;

  beforeEach(() => {
    pasta = mkdtempSync(path.join(tmpdir(), "radar-backup-"));
    db = abrirBanco(path.join(pasta, "radar.db"));
    db.exec("CREATE TABLE teste (x INTEGER); INSERT INTO teste VALUES (42);");
  });

  afterEach(() => {
    db.close();
    rmSync(pasta, { recursive: true, force: true });
  });

  it("copia o conteúdo do banco para o diretório de backup", async () => {
    const diretorio = path.join(pasta, "backups");
    const { arquivo, removidos } = await fazerBackup(db, {
      diretorio,
      agora: new Date("2026-11-30T03:30:00Z"),
    });

    expect(path.basename(arquivo)).toBe("radar-20261130-033000.db");
    expect(removidos).toEqual([]);

    const copia = new Database(arquivo, { readonly: true });
    const linha = copia.prepare("SELECT x FROM teste").get() as { x: number };
    copia.close();
    expect(linha.x).toBe(42);
  });

  it("mantém só os N mais recentes e não toca em outros arquivos", async () => {
    const diretorio = path.join(pasta, "backups");
    for (let dia = 1; dia <= 4; dia++) {
      await fazerBackup(db, {
        diretorio,
        agora: new Date(`2026-11-0${dia}T03:30:00Z`),
        manter: 2,
      });
    }
    writeFileSync(path.join(diretorio, "anotacoes.txt"), "não apagar");

    const { removidos } = await fazerBackup(db, {
      diretorio,
      agora: new Date("2026-11-05T03:30:00Z"),
      manter: 2,
    });

    expect(removidos.map((r) => path.basename(r))).toEqual(["radar-20261103-033000.db"]);
    expect(readdirSync(diretorio).sort()).toEqual([
      "anotacoes.txt",
      "radar-20261104-033000.db",
      "radar-20261105-033000.db",
    ]);
  });

  it("rejeita valor inválido de manter", async () => {
    await expect(
      fazerBackup(db, { diretorio: path.join(pasta, "b"), agora: new Date(), manter: 0 }),
    ).rejects.toThrow(/manter/);
  });
});
