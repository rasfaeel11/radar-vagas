import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * Criptografia do arquivo do banco para guardá-lo no branch `dados` do
 * repositório público (modo GitHub Actions). AES-256-GCM com chave derivada
 * da senha por scrypt.
 *
 * Formato: "RVG1" (4) | salt (16) | iv (12) | tag (16) | conteúdo cifrado
 */
const MAGICO = Buffer.from("RVG1", "ascii");
const TAM_SALT = 16;
const TAM_IV = 12;
const TAM_TAG = 16;
const CABECALHO = MAGICO.length + TAM_SALT + TAM_IV + TAM_TAG;
export const TAMANHO_MINIMO_CHAVE = 24;

function derivarChave(senha: string, salt: Buffer): Buffer {
  if (senha.length < TAMANHO_MINIMO_CHAVE) {
    throw new Error(`DB_CHAVE muito curta (mínimo ${TAMANHO_MINIMO_CHAVE} caracteres)`);
  }
  return scryptSync(senha, salt, 32);
}

/** Gera uma senha aleatória forte (base64url, 43 caracteres). */
export function gerarChave(): string {
  return randomBytes(32).toString("base64url");
}

export function cifrar(conteudo: Buffer, senha: string): Buffer {
  const salt = randomBytes(TAM_SALT);
  const iv = randomBytes(TAM_IV);
  const cipher = createCipheriv("aes-256-gcm", derivarChave(senha, salt), iv);
  const cifrado = Buffer.concat([cipher.update(conteudo), cipher.final()]);
  return Buffer.concat([MAGICO, salt, iv, cipher.getAuthTag(), cifrado]);
}

export function decifrar(dados: Buffer, senha: string): Buffer {
  if (dados.length < CABECALHO || !dados.subarray(0, MAGICO.length).equals(MAGICO)) {
    throw new Error("arquivo não está no formato do cofre (RVG1)");
  }
  let pos = MAGICO.length;
  const salt = dados.subarray(pos, (pos += TAM_SALT));
  const iv = dados.subarray(pos, (pos += TAM_IV));
  const tag = dados.subarray(pos, (pos += TAM_TAG));
  const decipher = createDecipheriv("aes-256-gcm", derivarChave(senha, salt), iv);
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(dados.subarray(pos)), decipher.final()]);
  } catch {
    throw new Error("não foi possível decifrar: DB_CHAVE errada ou arquivo corrompido");
  }
}
