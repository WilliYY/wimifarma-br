# Resumo administrativo das consultas medidas

`CheckoutShippingSummary` aparece na página `/admin/fretes`, após o painel de configurações existente. A página preserva `requireAdminPageRoute("/admin/fretes")` e sua matriz ADMIN. O componente consulta uma vez, ao montar, `GET /api/admin/fretes/cotacoes/resumo?days=7`, com `cache: "no-store"`; a API continua responsável pela autorização e pelo intervalo no fuso de Brasília.

O resumo é independente do carregamento, filtros e salvamento das configurações. Mostra as contagens agregadas com opções, sem opções e com erro nos últimos sete dias. Reconsultas contam novamente. Os números são consultas medidas, não pessoas, conversão ou cobertura de todas as tentativas. Zero é apresentado como ausência de consultas medidas no período, sem inferir ausência de uso.

Durante a consulta, mostra texto de carregamento sem zeros provisórios. Falha HTTP, JSON inválido ou contagem inválida mostra mensagem discreta e não revela o erro bruto. Não há repetição automática. Desmontar o componente cancela a requisição e evita atualizações tardias. Os três cartões se empilham em telas pequenas e formam três colunas a partir de `sm`; números podem quebrar linha.

Validação sintética: `node --import tsx --test src/components/admin/checkout-shipping-summary-ui.test.ts`. A fixture de navegador em largura de 390 px intercepta todas as requisições, sem loja, sessão real ou banco. Cobre carregamento, zero, contagens positivas, HTTP 503, HTTP 401 e resposta malformada, verificando uma consulta de sete dias, ausência de números em falha e ausência de detalhes privados. Essa fixture funcional não substitui a conferência visual do painel integrado no build de publicação.
