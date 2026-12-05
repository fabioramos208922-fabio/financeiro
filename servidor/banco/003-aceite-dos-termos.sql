-- Prova do aceite dos Termos de Uso e da Política de Privacidade no cadastro.
alter table usuarios add column termos_versao text;
alter table usuarios add column termos_aceitos timestamptz;
