# Integração do Alívio por MCP (somente leitura)

O Alívio tem um **servidor MCP** (Model Context Protocol) para outros sistemas **consultarem** o caixa
de uma conta: o CRM Torrinha, o Claude ou qualquer cliente MCP.

- **Somente leitura.** Não existe nenhuma ferramenta que lance, altere ou apague. A chave também só lê no banco.
- **Uma chave por conta.** Cada chave dá acesso ao caixa de uma conta só (a conta que gerou a chave).
- **Mesmos números do site.** Os cálculos vêm do próprio código do app (`js/dominio`), empacotado em
  `supabase/functions/mcp/dominio.js`. Um teste confere que saldo, projeção e resultado batem com o site.

## Peças

| Arquivo | O que é |
|---|---|
| `supabase/integracao.sql` | Tabela `chaves_integracao` e funções para gerar, listar, revogar e ler com a chave |
| `supabase/functions/mcp/index.ts` | A Edge Function (servidor MCP, HTTP) |
| `supabase/functions/mcp/ferramentas.js` | Ferramentas e protocolo MCP (puro, testado) |
| `supabase/functions/mcp/dominio.js` | Regras do app, **gerado** por `node testes/gerar-mcp-dominio.js` |
| `js/telas/integracoes.js` | Cartão **Configurações → Integrações (MCP)** no site |

## Instalar (uma vez)

1. **Banco:** Supabase → SQL Editor → New query → cole `supabase/integracao.sql` → **Run**.
   Pode rodar de novo sem problema.
2. **Função:** publique a Edge Function `mcp` **sem "Verify JWT"** (quem autoriza é a chave `alv_...`):
   ```bash
   supabase functions deploy mcp --no-verify-jwt
   ```
   Envie os três arquivos da pasta `supabase/functions/mcp` (`index.ts`, `ferramentas.js`, `dominio.js`).
   Não precisa de segredo novo: a função usa `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`, que o Supabase já fornece.
3. Recarregue o site: em **Configurações** aparece o cartão **Integrações (MCP)**. Ele só aparece com login
   (Supabase) e depois que o passo 1 foi feito.

## Gerar a chave

1. Entre no Alívio com a conta da empresa → **Configurações → Integrações (MCP)**.
2. Escreva para quem é (ex.: `CRM Torrinha`) → **Gerar chave**.
3. Copie a chave `alv_...` **na hora**. O banco guarda só o resumo (SHA-256): ela não aparece de novo.
4. Copie também o **Endereço do servidor MCP**:
   `https://trvokezrgvplkuhhcdfj.supabase.co/functions/v1/mcp`

Para cortar o acesso, toque em **Revogar** ao lado da chave (vale na hora). Máximo de 5 chaves ativas por conta.

## Ferramentas

Todas devolvem JSON (em `structuredContent` e como texto). Valores em reais, datas `AAAA-MM-DD`, horário do Brasil.

| Ferramenta | Parâmetros | Devolve |
|---|---|---|
| `resumo_financeiro` | — | saldo de hoje, situação (saudável / atenção / vai faltar dinheiro), previsão do fim do mês, menor saldo em 30 dias, dia em que fica negativo, resultado do mês, totais a receber e a pagar |
| `contas_a_receber` | `ate`, `so_vencidas`, `limite` (até 200) | contas a receber em ordem de data, com cliente, parcela e atraso |
| `contas_a_pagar` | `ate`, `so_vencidas`, `limite` | contas a pagar em ordem de data |
| `lancamentos` | `de`, `ate` (obrigatórios, até 366 dias), `tipo`, `situacao`, `busca`, `limite` | entradas e saídas do período |
| `resultado_do_mes` | `mes` (`AAAA-MM`) | entradas por forma, saídas por categoria, resultado, margem de contribuição |
| `projecao_de_caixa` | `dias` (1 a 180) | saldo dia a dia (semanal acima de 62 dias), menor saldo e primeiro dia negativo |
| `situacao_do_cliente` | `telefone` ou `nome` | quanto o contato deve, quanto está atrasado e as contas em aberto |

## Protocolo

- **Endereço:** `POST https://<projeto>.supabase.co/functions/v1/mcp`
- **Transporte:** MCP Streamable HTTP **sem sessão**: cada POST leva uma mensagem JSON-RPC 2.0 (ou um lote de até 20)
  e recebe a resposta em `application/json`. Notificações recebem `202`. Não há SSE (GET responde 405).
- **Chave:** `Authorization: Bearer alv_...` (ou `X-Alivio-Chave: alv_...`). Sem chave, chave errada ou revogada → `401`.
- **Versões do protocolo aceitas:** `2025-06-18`, `2025-03-26`, `2024-11-05`.

Teste rápido no terminal:

```bash
URL=https://trvokezrgvplkuhhcdfj.supabase.co/functions/v1/mcp
CHAVE=alv_...   # a sua chave

curl -s $URL -H "Authorization: Bearer $CHAVE" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

curl -s $URL -H "Authorization: Bearer $CHAVE" -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"resumo_financeiro","arguments":{}}}'
```

## Conectar ao CRM Torrinha

No repositório do CRM, `docs/INTEGRACAO-ALIVIO.md`. Resumo das variáveis no Render:

```
ALIVIO_MCP_MODE=real
ALIVIO_MCP_URL=https://trvokezrgvplkuhhcdfj.supabase.co/functions/v1/mcp
ALIVIO_MCP_TOKEN=alv_...
ALIVIO_TENANT_ID=<id da empresa no CRM>
```

O CRM mostra o bloco **Caixa no Alívio** no Painel Executivo (só para admin).

## Conectar ao Claude Desktop (opcional)

Junto com o MCP do CRM, o Claude consegue cruzar os dois (ex.: "quais clientes com visita marcada ainda devem?").
Em `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "alivio": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://trvokezrgvplkuhhcdfj.supabase.co/functions/v1/mcp",
               "--header", "Authorization:Bearer ${ALIVIO_CHAVE}"],
      "env": { "ALIVIO_CHAVE": "alv_..." }
    }
  }
}
```

Use uma chave só para o Claude (gere outra com o nome "Claude Desktop") para poder revogar separado.

## Segurança

- O banco guarda só o SHA-256 da chave; a chave tem 192 bits aleatórios.
- `ler_dados_integracao` só pode ser chamada pelo `service_role` (a Edge Function) e devolve apenas os documentos
  da conta dona da chave. As outras funções exigem login e só mexem nas chaves da própria conta.
- `ultimo_uso` mostra na tela quando a chave foi usada pela última vez.
- Não há escrita: mesmo com a chave vazada, ninguém altera o caixa. Revogue e gere outra.

## Manutenção

Mexeu em `js/dominio`? Rode e republique a função:

```bash
node testes/gerar-mcp-dominio.js
node testes/testes.js
```

O teste "integração MCP" falha se `dominio.js` estiver desatualizado e confere, com os dados de demonstração,
que os números do MCP são os mesmos do site.
