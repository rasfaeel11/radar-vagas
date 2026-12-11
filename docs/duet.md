# Candidatura automática com o Claude Duet

O radar-vagas encontra e pontua as vagas. O [Claude Duet](https://claude.com/resources/articles/claude-duet-waitlist-lifted) se candidata a elas pelo navegador dele. Como o Duet não tem API, os dois conversam por **dois arquivos num repositório privado do GitHub**:

```
radar-vagas (Actions, a cada 15 min)          repo privado              Claude Duet (1x por dia)
  importa candidaturas.json  ◄──────────  candidaturas.json  ◄──────  registra cada tentativa
  publica fila.json          ──────────►  fila.json          ──────►  lê as vagas e se candidata
                                                                       + LinkedIn e outros sites
                                                                       + te manda o resumo
```

- **`fila.json`**: até `FILA_TAMANHO` vagas (padrão 20) coletadas nos últimos `FILA_DIAS` dias, com score ≥ 40, sem clique no Telegram e sem candidatura registrada, em ordem de score. Também vai com os perfis de `config/perfis.json`, que servem de critério de busca no LinkedIn e nos outros sites.
- **`candidaturas.json`**: um array onde o Duet acrescenta uma entrada por vaga tentada. Quando a entrada é `enviada` e tem `vagaId`, o ciclo marca a vaga como **Apliquei** (conta no `/semana`). Vaga tentada sai da fila, qualquer que seja o status.

## 1. Repositório privado

1. Crie um repositório **privado**, vazio (ex.: `radar-vagas-fila`). Ele não pode ser público: a fila mostra a sua busca de emprego.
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
2. Envie ao Duet o seu **CV** (PDF) e os dados que os formulários costumam pedir: telefone, cidade, LinkedIn, GitHub, pretensão salarial, disponibilidade, se precisa de visto, etc. Esses dados ficam **só no Duet**. Não coloque nada disso no radar-vagas nem no repo da fila.
3. Faça login no **LinkedIn** e nos outros sites (Gupy, etc.) no navegador do Duet. Ele não vê a sua senha.
4. Crie uma **tarefa recorrente diária** no horário que preferir. O resumo do Telegram sai às 8h, então 9h funciona bem. Use a instrução abaixo.

### Instrução da tarefa (cole no Duet)

> Todo dia, faça minhas candidaturas a vagas:
>
> 1. Leia `fila.json` no repositório GitHub `SEU-USUARIO/radar-vagas-fila` e leia o `candidaturas.json`, para não repetir vaga.
> 2. Para cada vaga de `fila.json`, em ordem de score: abra o `url`, encontre o formulário de candidatura (pode levar ao site da empresa, Greenhouse, Lever, Gupy, LinkedIn…) e se candidate com o meu CV e meus dados. Perguntas abertas: responda em português (ou no idioma da vaga), curto e verdadeiro, com base no meu CV. Nunca invente experiência.
> 3. Depois, busque vagas no **LinkedIn e em outros sites** de vagas que batam com os `perfis` do `fila.json`: títulos de `titulosBons`, nível em `niveis`, modalidade em `modalidades` (presencial só em `locaisPresencialAceito`), sem nenhum termo de `eliminatorios` no título. Candidate-se a até 15 delas, inclusive quando a vaga leva para o site da empresa.
> 4. Pule a vaga e use status `manual` quando houver CAPTCHA ou verificação anti-robô, teste técnico, criação de conta que exija confirmação minha, ou pergunta que você não sabe responder com segurança. Use `pulada` quando a vaga não servir (já encerrada, exige senioridade, fora do perfil) e `falhou` quando der erro.
> 5. Ao fim de cada vaga, acrescente um objeto ao array de `candidaturas.json` no mesmo repositório (sem apagar os anteriores):
>
>    ```json
>    {
>      "url": "https://...",
>      "vagaId": "id da vaga em fila.json, ou null se veio do LinkedIn/outro site",
>      "titulo": "Desenvolvedor Júnior",
>      "empresa": "Acme",
>      "site": "linkedin | greenhouse | lever | gupy | site da empresa…",
>      "status": "enviada | manual | falhou | pulada",
>      "motivo": "por que ficou manual/falhou/pulada, ou null",
>      "data": "2026-12-11T09:30:00-03:00"
>    }
>    ```
>
> 6. No fim, me mande um resumo: quantas candidaturas foram enviadas (por site), a lista das `manual` com link e motivo (para eu terminar à mão) e as que falharam.

## Limites

- **CAPTCHA** e verificações anti-robô não são burladas: essas vagas voltam para você como `manual`.
- Formulários **sem confirmação** dependem das configurações do próprio Duet. Ele pode pedir sua aprovação em algumas etapas.
- **LinkedIn e outros sites** proíbem automação nos termos de uso. Existe risco de restrição da conta (decisão do autor, veja o AGENTS.md).
- Entradas malformadas no `candidaturas.json` são ignoradas uma a uma e aparecem como aviso no log do Actions (`[fila] candidatura #N ignorada`). As outras entradas continuam valendo.
- Para desligar, apague `FILA_REPO` e `FILA_TOKEN` das variáveis e segredos do repositório. O ciclo então pula a etapa.
