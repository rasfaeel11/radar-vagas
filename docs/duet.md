# Candidatura automática com o Claude Duet

O radar-vagas encontra e pontua as vagas. O [Claude Duet](https://claude.com/resources/articles/claude-duet-waitlist-lifted) se candidata a elas **1x por dia, de madrugada**, e de manhã você acorda com o resumo. Como o Duet não tem API, os dois conversam por **dois arquivos num repositório privado do GitHub**:

```
radar-vagas (Actions, a cada 15 min)            repo privado             Claude Duet (4h, 1x por dia)
  importa e esvazia candidaturas.json  ◄──  candidaturas.json  ◄──  registra cada tentativa
  publica fila.json                    ──►  fila.json          ──►  se candidata às vagas da fila
                                                                     e te manda o resumo
```

O Duet **só se candidata às vagas da fila**. Ele não sai buscando vagas. Os dois arquivos são pequenos de propósito, para gastar poucos tokens:

- **`fila.json`**: até `FILA_TAMANHO` vagas (padrão 20) coletadas nos últimos `FILA_DIAS` dias, com score ≥ 40, sem clique no Telegram e sem candidatura registrada, já em ordem de score. Cada vaga traz só `id`, `titulo`, `empresa` e `url`.
- **`candidaturas.json`**: o Duet escreve uma linha curta por vaga tentada. O ciclo importa, completa com os dados do banco e **esvazia o arquivo**, então o Duet sempre começa com `[]`. O histórico fica no banco. `enviada` vira **Apliquei** (conta no `/semana`), e uma vaga tentada sai da fila, qualquer que seja o status.

## 1. Repositório privado

1. Crie um repositório **privado** e vazio (ex.: `radar-vagas-fila`). Ele não pode ser público: a fila mostra a sua busca de emprego.
2. Crie um **token fine-grained** em GitHub → Settings → Developer settings → Fine-grained tokens:
   - _Repository access_: **Only select repositories** → só o repo da fila;
   - _Permissions_ → _Contents_: **Read and write**;
   - validade: a maior que você aceitar (anote para renovar).
3. No `.env`:

   ```
   FILA_REPO=seu-usuario/radar-vagas-fila
   FILA_TOKEN=github_pat_...
   ```

4. `npm run configurar:actions` envia o `FILA_TOKEN` como segredo e o `FILA_REPO` como variável.
5. Teste: `gh workflow run ciclo.yml` e confira se `fila.json` e `candidaturas.json` apareceram no repo privado. No log do Actions procure as linhas `[fila]`.

## 2. Configurar o Duet

1. Conecte o **GitHub** ao Duet com acesso ao repo da fila (leitura e escrita).
2. Envie ao Duet o seu **CV** (PDF) e os dados que os formulários costumam pedir: telefone, cidade, LinkedIn, GitHub, pretensão salarial, disponibilidade, etc. Esses dados ficam **só no Duet**. Não coloque nada disso no radar-vagas nem no repo da fila.
3. Faça login, no navegador do Duet, nos sites para onde as vagas costumam levar (LinkedIn, Gupy...). Ele não vê a sua senha. O e-mail o Duet já tem.
4. Crie uma **tarefa recorrente diária às 4h** com a instrução abaixo. A coleta roda a cada 3h, então às 4h a fila já está atualizada. O resumo chega antes de você acordar.

### Instrução da tarefa (cole no Duet)

> Todo dia às 4h, faça minhas candidaturas. Seja econômico: não busque outras vagas e não leia nada além do necessário.
>
> 1. Leia `fila.json` no repositório GitHub `SEU-USUARIO/radar-vagas-fila`. Se `vagas` estiver vazio, só me avise que não houve vagas hoje.
> 2. Para cada vaga, na ordem: abra o `url` e se candidate do jeito que a vaga pedir (formulário, site da empresa, Greenhouse, Lever, Gupy, LinkedIn). Se a vaga pedir **CV por e-mail**, mande do meu e-mail, com o CV em anexo, uma mensagem curta e o título da vaga no assunto. Perguntas abertas: responda curto e verdadeiro, com base no meu CV, no idioma da vaga. Nunca invente experiência.
> 3. Use status `manual` quando houver CAPTCHA ou verificação anti-robô, teste técnico, criação de conta que precise de confirmação minha, ou pergunta que você não sabe responder com segurança. Use `pulada` quando a vaga não servir (encerrada, exige senioridade) e `falhou` quando der erro.
> 4. No fim, grave em `candidaturas.json`, no mesmo repositório, um array com uma linha por vaga tentada:
>
>    ```json
>    [
>      { "vagaId": "id da vaga em fila.json", "status": "enviada", "via": "email" },
>      { "vagaId": "...", "status": "manual", "motivo": "CAPTCHA" }
>    ]
>    ```
>
>    `vagaId` e `status` (`enviada` | `manual` | `falhou` | `pulada`) são obrigatórios. `via` (formulario, email, gupy, linkedin...) e `motivo` são opcionais. Se o arquivo não estiver vazio, acrescente sem apagar o que já existe.
>
> 5. Me mande o resumo: quantas candidaturas foram enviadas e para quais empresas, a lista das `manual` com link e motivo (para eu terminar à mão) e as que falharam.

## Limites

- **CAPTCHA** e verificações anti-robô não são burladas: essas vagas voltam para você como `manual`.
- Formulários **sem confirmação** dependem das configurações do próprio Duet. Ele pode pedir sua aprovação em algumas etapas, e às 4h isso fica parado até você responder.
- **LinkedIn e outros sites** proíbem automação nos termos de uso. Existe risco de restrição da conta (decisão do autor, veja o AGENTS.md).
- Entradas malformadas no `candidaturas.json` **ficam no arquivo** e aparecem como aviso no log do Actions (`[fila] candidatura #N malformada`). Entradas com `vagaId` que não existe no banco são descartadas, também com aviso.
- Para desligar, apague `FILA_REPO` e `FILA_TOKEN` das variáveis e segredos do repositório. O ciclo então pula a etapa.
