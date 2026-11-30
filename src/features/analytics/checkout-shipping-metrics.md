# Agregado de resultados da cotação do checkout

Esta instrumentação conta requisições válidas que chegam a `quoteCart` pela rota
`POST /api/fretes/cotacao`, no servidor em ambiente de produção. Cada requisição
incrementa somente uma das categorias `WITH_OPTIONS`, `NO_OPTIONS` ou `ERROR` no
dia de início da cotação, no fuso `America/Sao_Paulo`. O resultado com opções
inclui qualquer opção devolvida pelo serviço, inclusive um benefício de frete
que zere seu preço. Retirada e entrega local que não chamam esta rota não entram
neste contador; suas regras, inclusive entrega local gratuita, são preservadas.

Requisições rejeitadas por origem, corpo, versão das condições ou limite de
requisições não entram no denominador. `DNT: 1` e `Sec-GPC: 1` impedem a
instrumentação; desenvolvimento e testes também ficam excluídos. O limite de
requisições da rota permanece o existente. Os erros de negócio de uma cotação
válida entram em `ERROR`, sem armazenar a mensagem ou classificar sua causa.

O contador não mede pessoas, carrinhos distintos, pedidos, pagamentos, taxa de
conversão ou abandono. Reconsultas contam novamente. Não há associação a
`SiteVisit`, Miauby, conta, pedido ou pagamento. Os opt-outs dos lembretes de
carrinho por e-mail permanecem separados e não são usados como consentimento
para esta medição. O resultado calculado no servidor não comprova que a pessoa
visualizou a resposta.

O registro contém somente data, categoria e quantidade. Não armazena nem envia
CEP, produto, preço, token de cotação, IP, identificador de navegador, cookie,
URL, referenciador, agente do navegador, contato ou texto de erro. Não cria
cookies, eventos no cliente ou comunicação externa.

O incremento atômico usa `after()` e inicia depois da resposta pública. Cada
processo admite uma gravação pendente por vez. A espera pela transação tem teto
de 150 ms e a transação tem teto de 500 ms. O PostgreSQL limita a espera por
locks a 150 ms e a execução de cada comando a 250 ms nessa transação. Cotações
recebidas enquanto a gravação está pendente continuam respondendo normalmente.

Os totais representam os registros persistidos. Sob concorrência, falha ou
queda do processo, algumas cotações podem ficar fora da medição. O sistema
registra avisos fixos de falha, com zero tentativas automáticas de reenvio.
O painel mostra zeros quando ainda não há registros para a data. A medição
começa após a implantação.

A primeira fatia não altera preços, descontos, meta de frete, progresso,
opções/tokens devolvidos, entrega local grátis, compras, pedidos ou pagamentos.
Os testes usam somente dados sintéticos e banco simulado. A validação local não
comprova ativação ou persistência em produção.

## Persistência e leitura administrativa

A migration aditiva `20261130120000_checkout_shipping_quote_metrics` cria somente
um enum de três resultados e a tabela `CheckoutShippingQuoteDailyMetric`, com
chave composta `(day, result)` e contador inteiro não negativo. São no máximo
três linhas por dia; não há retenção ou expurgo automático nesta fatia. O índice
da chave atende à consulta por intervalo. O incremento usa `upsert` atômico, sem
ler o contador primeiro. Se o limite do inteiro for atingido, a gravação falha
isoladamente, sem reiniciar o contador nem alterar a cotação.

`GET /api/admin/fretes/cotacoes/resumo?days=7` usa a autenticação e a matriz
existente de `/admin/fretes` (somente ADMIN), antes de acessar o banco. O período
padrão é sete dias, incluindo o dia atual de Brasília; aceita inteiros entre 1 e
31, sem parâmetros `days` repetidos. A consulta seleciona só os três campos
agregados e limita a leitura a 93 linhas. A resposta privada `no-store` traz
`timeZone`, `days` (`day`, `withOptions`, `noOptions`, `error`) e `totals`.
Dias sem linhas têm zero registros, sem atribuição de jornada ou pessoas.
Período inválido retorna 422; falha do banco retorna 503, sem zero fabricado nem
texto bruto do erro. Não há novo card de dashboard nesta etapa.

A migration deve ser aplicada pelo procedimento de release antes de ativar o
código. Reverter a aplicação não exige apagar a tabela. A implementação foi
preparada somente localmente: não houve migration, deploy ou coleta real na
loja.

## Verificação do ciclo de execução

`checkout-shipping-lifecycle.test.ts` usa o `after()` e `AfterContext` reais do
Next instalado, com HTTP em loopback e persistência sintética bloqueada por uma
promessa. Comprova que o callback começa após `finish`, que a resposta termina
antes da gravação e que `waitUntil` acompanha sua conclusão. Também cobre as
falhas síncronas por ausência de contexto ou `waitUntil`. Não é um teste de
transportadora, banco real ou deploy completo do Next.

O projeto usa `output: "standalone"` e runtime Node. A implementação local de
`NextServer.getInternalWaitUntil()` acompanha as tarefas até o fechamento do
servidor; uma interrupção abrupta ainda pode perder contagens. Não se presume
suporte em um adaptador serverless diferente. O teste foi executado com Next
15.5.28 disponível em `node_modules`; o manifesto do projeto declara 15.5.29.
Não houve instalação ou atualização de dependência nesta tarefa. A versão do
release deve ser verificada pela integração antes de publicar.

## Rollback da coleta e da leitura

O rollback é de aplicação, sem operação destrutiva no banco:

1. Para parar somente a coleta, retirar os trechos de instrumentação adicionados
   a `POST /api/fretes/cotacao`: captura do dia/resultado e bloco `finally` com
   `after()`. Preservar as validações e qualquer outra correção posterior da
   rota. O resumo administrativo pode continuar lendo o histórico armazenado.
2. Para parar somente a leitura, retirar a nova rota administrativa
   `/api/admin/fretes/cotacoes/resumo`. Não foi criado card nem cliente consumidor
   nesta etapa. A autorização das outras rotas permanece intacta.
3. Para reverter ambos, aplicar os dois passos no release anterior compatível,
   pela janela normal de revisão e publicação. Manter o modelo/enum no schema e
   o arquivo da migration no histórico de código, além da tabela e dos registros
   de migration no PostgreSQL. Não executar `DROP`, `DELETE`, `TRUNCATE`, reset
   de migrations ou manipulação de `_prisma_migrations` para esta reversão.
4. Antes de publicar a reversão, testar a cotação com os mesmos mocks de
   sucesso/erro e comprovar que nenhum callback de coleta é agendado. Depois que
   todos os processos estiverem na versão revertida, conferir somente em
   leitura que os totais históricos permanecem disponíveis no banco e não há
   novas gravações desta instrumentação. Durante um rollout misto ainda podem
   existir callbacks pendentes da versão anterior.

A migration é aditiva e a aplicação anterior não depende da tabela nova. Os
contadores históricos podem ser retomados pelo mesmo modelo em um release
posterior, sem apagar dados nem tentar reconstruir requisições perdidas. Este
plano não foi executado no ambiente da loja.

O teste de privacidade registra os nomes exatos consultados pelo contador:
somente `DNT` e `Sec-GPC` em produção, nenhum em testes. Os acessos preexistentes
a Origin, versão das condições e IP para validação e limite da rota não passam
a fazer parte do agregado.
