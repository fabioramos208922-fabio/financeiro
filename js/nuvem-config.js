/* Conexão com o Supabase (login e dados de cada pessoa na nuvem).
   Preencha com os dados do seu projeto em supabase.com: Project Settings > API.
   A chave "anon" é pública e pode ficar aqui; quem protege os dados são as regras
   de supabase/tabela.sql. Deixe em branco para usar o app sem login (dados só no navegador). */
const SUPABASE_URL = "https://trvokezrgvplkuhhcdfj.supabase.co";
const SUPABASE_CHAVE = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRydm9rZXpyZ3ZwbGt1aGhjZGZqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTkyODEsImV4cCI6MjExMTk3NTI4MX0.TsllFX-GCgaZJ32jYd9QL2NH95umBLTjfgZZxbcwLJc";
/* Mude para true depois de ligar o Google no Supabase (passo a passo em supabase/LEIA-ME.md). */
const SUPABASE_GOOGLE = false;
