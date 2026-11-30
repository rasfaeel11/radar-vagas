/**
 * Guarda o banco criptografado no branch `dados` do próprio repositório
 * (modo GitHub Actions) e baixa de volta. Funciona em qualquer computador
 * com git + acesso ao repositório + a mesma DB_CHAVE.
 *
 *   node dist/dados.js baixar [--forcar]   # branch dados → DB_PATH
 *   node dist/dados.js enviar              # DB_PATH → branch dados (force-push de 1 commit)
 *
 * O branch tem um único commit (sem histórico, para não crescer) com:
 *   radar.db.enc               banco atual
 *   backups/radar-<dia>.db.enc último estado de cada dia da semana (7 cópias rotativas)
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { carregarArquivoEnv } from "./config/env.js";
import { cifrar, decifrar } from "./store/cofre.js";

const BRANCH = "dados";
const REMOTO = process.env.DADOS_REMOTO?.trim() || "origin";
const ARQUIVO = "radar.db.enc";
const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sab"] as const;

const LEIAME = `# Branch de dados do radar-vagas

Gerado automaticamente pelo workflow \`ciclo\`. Não edite à mão.

Os arquivos \`.enc\` são o banco SQLite criptografado (AES-256-GCM) com o segredo
\`DB_CHAVE\`. Para baixar e abrir localmente: \`npm run build && npm run dados:baixar\`.
`;

function git(args: string[], input?: Buffer | string): string {
  return execFileSync("git", args, {
    input,
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 512 * 1024 * 1024,
  }).trim();
}

function gitBuffer(args: string[]): Buffer {
  return execFileSync("git", args, {
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 512 * 1024 * 1024,
  });
}

function chave(): string {
  const valor = process.env.DB_CHAVE?.trim();
  if (!valor) throw new Error("DB_CHAVE não definida (.env ou segredo do GitHub)");
  return valor;
}

/** Busca o branch de dados; devolve o SHA do commit ou null se ainda não existe. */
function buscarBranch(): string | null {
  try {
    git(["ls-remote", "--exit-code", "--heads", REMOTO, BRANCH]);
  } catch {
    return null;
  }
  git(["fetch", "--depth=1", REMOTO, `+refs/heads/${BRANCH}:refs/remotes/${REMOTO}/${BRANCH}`]);
  return git(["rev-parse", `refs/remotes/${REMOTO}/${BRANCH}`]);
}

function diaDaSemana(timezone: string): string {
  const curto = new Intl.DateTimeFormat("en-US", { timeZone: timezone, weekday: "short" })
    .format(new Date())
    .toLowerCase();
  const indice = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(curto);
  return DIAS[indice] ?? "dom";
}

function baixar(caminhoDb: string, forcar: boolean): void {
  const sha = buscarBranch();
  if (!sha) {
    console.log(`Branch "${BRANCH}" ainda não existe: começando com banco vazio.`);
    return;
  }
  if (existsSync(caminhoDb) && !forcar) {
    throw new Error(`${caminhoDb} já existe. Use --forcar para sobrescrever.`);
  }
  const conteudo = decifrar(gitBuffer(["show", `${sha}:${ARQUIVO}`]), chave());
  mkdirSync(path.dirname(caminhoDb), { recursive: true });
  for (const sufixo of ["-wal", "-shm"]) rmSync(caminhoDb + sufixo, { force: true });
  writeFileSync(caminhoDb, conteudo);
  console.log(`Banco restaurado do branch "${BRANCH}" (${sha.slice(0, 7)}) em ${caminhoDb}`);
}

function enviar(caminhoDb: string, timezone: string): void {
  if (!existsSync(caminhoDb)) throw new Error(`Banco não encontrado em ${caminhoDb}`);

  // Garante que tudo do WAL está no arquivo principal antes de copiar
  const db = new Database(caminhoDb);
  db.pragma("wal_checkpoint(TRUNCATE)");
  db.close();

  const senha = chave();
  const cifrado = cifrar(readFileSync(caminhoDb), senha);
  const blobBanco = git(["hash-object", "-w", "--stdin"], cifrado);
  const blobLeiame = git(["hash-object", "-w", "--stdin"], LEIAME);

  // Backups rotativos: mantém os dos outros dias e troca o de hoje
  const backups = new Map<string, string>();
  const anterior = buscarBranch();
  if (anterior) {
    const listagem = (() => {
      try {
        return git(["ls-tree", `${anterior}:backups`]);
      } catch {
        return "";
      }
    })();
    for (const linha of listagem.split("\n").filter(Boolean)) {
      const [info, nome] = linha.split("\t");
      const shaBlob = info?.split(" ")[2];
      if (nome && shaBlob) backups.set(nome, shaBlob);
    }
  }
  backups.set(`radar-${diaDaSemana(timezone)}.db.enc`, blobBanco);

  const arvoreBackups = git(
    ["mktree"],
    [...backups].map(([nome, sha]) => `100644 blob ${sha}\t${nome}\n`).join(""),
  );
  const arvore = git(
    ["mktree"],
    [
      `100644 blob ${blobLeiame}\tLEIAME.md\n`,
      `040000 tree ${arvoreBackups}\tbackups\n`,
      `100644 blob ${blobBanco}\t${ARQUIVO}\n`,
    ].join(""),
  );

  const identidade = {
    GIT_AUTHOR_NAME: "radar-vagas",
    GIT_AUTHOR_EMAIL: "radar-vagas@users.noreply.github.com",
    GIT_COMMITTER_NAME: "radar-vagas",
    GIT_COMMITTER_EMAIL: "radar-vagas@users.noreply.github.com",
  };
  const commit = execFileSync(
    "git",
    ["commit-tree", arvore, "-m", `dados: ${new Date().toISOString()}`],
    { env: { ...process.env, ...identidade }, encoding: "utf8" },
  ).trim();

  git(["push", "--force", REMOTO, `${commit}:refs/heads/${BRANCH}`]);
  console.log(`Banco enviado para o branch "${BRANCH}" (${commit.slice(0, 7)})`);
}

function main(): void {
  carregarArquivoEnv();
  const [comando, ...flags] = process.argv.slice(2);
  const caminhoDb = process.env.DB_PATH?.trim() || "./data/radar.db";
  const timezone = process.env.TZ?.trim() || "America/Recife";

  if (comando === "baixar") baixar(caminhoDb, flags.includes("--forcar"));
  else if (comando === "enviar") enviar(caminhoDb, timezone);
  else throw new Error("uso: node dist/dados.js <baixar [--forcar] | enviar>");
}

try {
  main();
} catch (erro) {
  console.error("Falha:", erro instanceof Error ? erro.message : erro);
  process.exit(1);
}
