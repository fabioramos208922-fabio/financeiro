# Recebimentos do CRM no Alívio

Em **Importar extrato**, o cartão **Recebimentos do CRM** busca os pagamentos registrados no CRM Trilha Certa.
Você confere a lista e clica em Importar. O Alívio só lê o CRM: usa apenas a ferramenta `listar_recebimentos`.

## O que acontece com cada pagamento

| Situação | O que o Alívio faz |
|---|---|
| Pagamento novo | Lança como entrada e liga ao cliente (cria o contato se ele não existir) |
| Há um valor a receber igual, do mesmo cliente ou sem cliente, com até 7 dias de diferença | Dá baixa nele |
| Já foi trazido do CRM antes | Ignora |
| Já existe uma entrada igual, com até 3 dias de diferença | Deixa desmarcado, para você decidir |
| Sem data, valor ou identificação | Não lança e avisa na tela |
| Estornado ou cancelado | Não traz |

O extrato do banco faz a mesma checagem: o dinheiro que já veio do CRM aparece desmarcado.

Limites: cartão com a taxa descontada tem valor diferente no banco, então o Alívio não percebe que é a mesma venda.
Um pagamento estornado no CRM **depois** de importado precisa ser apagado à mão no Alívio.

## Publicar no Supabase (uma vez)

1. **Banco:** SQL Editor → New query → cole `supabase/integracao.sql` → **Run** (pode rodar de novo sem problema).
2. **Funções:** na pasta do projeto:
   ```powershell
   npx supabase login
   npx supabase functions deploy mcp crm-recebimentos --no-verify-jwt --project-ref trvokezrgvplkuhhcdfj
   ```
   (`mcp` é o caminho contrário: o CRM lendo o Alívio. `--no-verify-jwt` porque cada função confere o acesso sozinha.)
3. **Site:** publique os arquivos e recarregue. Nenhum segredo novo é necessário.

## Conectar (cada conta faz a sua)

1. No CRM: **Configurações → Integrações → Conectar outros sistemas** → chave do tipo **Sistema**, nome `Alívio`, só **Ler dados**.
2. No Alívio: **Configurações → CRM Trilha Certa** → cole o endereço (`https://.../api/mcp`) e a chave `crm_...` → **Conectar CRM**.
   O Alívio testa antes de salvar. Se o servidor do CRM estiver dormindo, o teste pode levar até um minuto.

## Segurança

- A chave fica no cofre do Supabase (Vault) e nunca volta ao navegador; a tela mostra só os 4 últimos caracteres.
- A conexão é por conta: ninguém vê os recebimentos de outra.
- Só são aceitos endereços públicos em `https`. **Desconectar** apaga a chave; para cortar o acesso de vez, revogue-a também no CRM.
