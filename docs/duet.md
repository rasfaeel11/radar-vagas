# Candidatura com o Claude Duet

O radar-vagas encontra e pontua as vagas. O [Claude Duet](https://claude.com/resources/articles/claude-duet-waitlist-lifted) **prepara as candidaturas de madrugada** e, de manhã, você aprova o envio com um toque. Como o Duet não tem API, os dois conversam por **dois arquivos num repositório privado do GitHub**:

```
radar-vagas (Actions, a cada 15 min)            repo privado             Claude Duet
  importa e esvazia candidaturas.json  ◄──  candidaturas.json  ◄──  registra cada tentativa
  publica fila.json                    ──►  fila.json          ──►  4h: prepara os rascunhos
                                                                     manhã: você aprova e ele envia
```

**Por que não envia sozinho às 4h:** o que vai no seu nome (e-mail, formulário) precisa do seu ok na hora, e uma tarefa agendada roda sem ninguém para aprovar. Ela também não faz login em site nenhum. Então às 4h o Duet deixa tudo pronto e, quando você abre o app, toca em **Enviar** em cada rascunho.

O Duet **só trabalha nas vagas da fila**. Ele não sai buscando vagas. Os dois arquivos são pequenos de propósito, para gastar poucos tokens:

- **`fila.json`**: até `FILA_TAMANHO` vagas (padrão 20) coletadas nos últimos `FILA_DIAS` dias, com score ≥ 40, sem clique no Telegram e sem candidatura registrada, já em ordem de score. Cada vaga traz `id`, `titulo`, `empresa`, `url`, `perfil` (`dev` ou `suporte`, diz qual CV usar) e `email` (para onde mandar o CV quando a descrição pede envio por e-mail; senão `null`).
- **`candidaturas.json`**: o Duet escreve uma linha curta por vaga tentada. O ciclo importa, completa com os dados do banco e **esvazia o arquivo**, então o Duet sempre começa com `[]`. O histórico fica no banco. `enviada` vira **Apliquei** (conta no `/semana`), e uma vaga tentada sai da fila, qualquer que seja o status.

### O que dá para automatizar de verdade

| Como a vaga pede                | O que acontece                                                                                                   |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| CV por e-mail (`email` na fila) | Às 4h o Duet escreve o e-mail com o CV certo em anexo. De manhã você toca em Enviar.                             |
| Formulário (Greenhouse, Lever…) | Com você presente, o Duet preenche. Caixa de consentimento, autodeclarações e "autorizado a trabalhar" são suas. |
| Gupy, LinkedIn, sites com login | Fica `manual`: Gupy pede conta e testes, e os termos do LinkedIn proíbem automação.                              |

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

1. Conecte o **GitHub** ao Duet e diga a ele o nome do repo da fila, para ele ler e escrever lá.
2. Envie ao Duet o seu **CV** (PDF), um por perfil se tiver (`dev` e `suporte`), e os dados que os formulários costumam pedir: telefone, cidade, LinkedIn, GitHub, pretensão salarial, disponibilidade. Esses dados ficam **só no Duet**. Não coloque nada disso no radar-vagas nem no repo da fila.
3. Peça ao Duet uma **tarefa diária às 4h** com a instrução abaixo. A coleta roda a cada 3h, então às 4h a fila já está atualizada.

### Instrução da tarefa diária (cole no Duet)

> Todo dia às 4h, prepare minhas candidaturas. Seja econômico: não busque outras vagas e não leia nada além do necessário.
>
> 1. Leia `fila.json` no repositório `SEU-USUARIO/radar-vagas-fila`. Se `vagas` estiver vazio, só me avise que não houve vagas hoje.
> 2. Para cada vaga com `email`: escreva um e-mail curto em meu nome, com o título da vaga no assunto e o CV do `perfil` da vaga em anexo, e deixe como rascunho para eu aprovar. Não envie.
> 3. Para cada vaga sem `email`: abra o `url` só para ver como ela pede a candidatura. Se for formulário simples, liste para fazermos juntos de manhã. Se pedir login, conta nova, teste técnico ou tiver CAPTCHA, marque `manual`. Se estiver encerrada ou exigir senioridade, marque `pulada`.
> 4. Grave em `candidaturas.json` só as `manual` e `pulada`, uma linha por vaga, sem apagar o que já existe:
>
>    ```json
>    [{ "vagaId": "id da vaga em fila.json", "status": "manual", "motivo": "Gupy" }]
>    ```
>
> 5. Me mande o resumo: os rascunhos prontos para eu aprovar, os formulários para fazermos juntos e as `manual` com link e motivo.
>
> Quando eu aprovar e um e-mail for enviado, ou um formulário for concluído comigo, acrescente em `candidaturas.json` a linha com `"status": "enviada"` e `"via"` (`email`, `formulario`...).

`vagaId` e `status` (`enviada` | `manual` | `falhou` | `pulada`) são obrigatórios. `via` e `motivo` são opcionais.

## Limites

- **Nada sai às 4h sem você.** E-mail e formulário só vão depois do seu ok de manhã.
- **CAPTCHA** e verificações anti-robô não são burladas: essas vagas voltam para você como `manual`.
- **Login, conta nova, consentimento e autodeclarações** são sempre seus.
- **LinkedIn e outros sites** proíbem automação nos termos de uso, então ficam `manual`.
- Entradas malformadas no `candidaturas.json` **ficam no arquivo** e aparecem como aviso no log do Actions (`[fila] candidatura #N malformada`). Entradas com `vagaId` que não existe no banco são descartadas, também com aviso.
- Para desligar, apague `FILA_REPO` e `FILA_TOKEN` das variáveis e segredos do repositório. O ciclo então pula a etapa.
