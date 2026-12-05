-- Teste grátis com cartão: a conta nova escolhe o plano e cadastra o cartão no Mercado Pago;
-- a primeira cobrança é no 8º dia. O acesso passa a depender só de pago_ate (cartão cadastrado,
-- pagamento em dia ou cortesia). teste_usado impede repetir os 7 dias grátis.
alter table assinaturas add column teste_usado boolean not null default false;
