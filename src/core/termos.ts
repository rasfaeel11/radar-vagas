/**
 * Busca de termos como palavra/expressão inteira em textos já normalizados.
 * Um termo casa quando não tem letra ou dígito colado antes nem depois:
 * "node" casa em "node.js", mas "dev" não casa em "devops" e "postgres" não casa em "postgresql".
 */

function ehAlfanumerico(caractere: string | undefined): boolean {
  return caractere !== undefined && /[a-z0-9]/.test(caractere);
}

/** Posição da primeira ocorrência de `termo` como palavra inteira em `texto`, ou -1. */
export function posicaoTermo(texto: string, termo: string): number {
  if (termo === "") return -1;
  let inicio = texto.indexOf(termo);
  while (inicio !== -1) {
    const antes = texto[inicio - 1];
    const depois = texto[inicio + termo.length];
    if (!ehAlfanumerico(antes) && !ehAlfanumerico(depois)) return inicio;
    inicio = texto.indexOf(termo, inicio + 1);
  }
  return -1;
}

export function contemTermo(texto: string, termo: string): boolean {
  return posicaoTermo(texto, termo) !== -1;
}

/** Termos (na ordem recebida) que aparecem em algum dos textos. */
export function termosEncontrados(textos: readonly string[], termos: readonly string[]): string[] {
  return termos.filter((termo) => textos.some((texto) => contemTermo(texto, termo)));
}
